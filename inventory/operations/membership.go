package operations

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"github.com/cloudreve/Cloudreve/v4/ent"
	"github.com/cloudreve/Cloudreve/v4/inventory/types"
	"github.com/cloudreve/Cloudreve/v4/pkg/conf"
	"strings"
	"time"
)

var (
	ErrGroup   = errors.New("该用户组不可购买，请选择有效的普通会员组")
	ErrCurrent = errors.New("当前用户组不适用此套餐，已有会员请续费同一用户组")
	ErrPeriod  = errors.New("该周期未出售或价格已变化，请刷新套餐")
	ErrRefund  = errors.New("仅可按购买倒序退回当前有效的会员订单")
)

type GroupChoice struct {
	ID       int    `json:"id"`
	Name     string `json:"name"`
	Capacity int64  `json:"capacity"`
}
type Subscription struct {
	GroupID   int    `json:"group_id"`
	GroupName string `json:"group_name"`
	Expires   int64  `json:"expires_ms"`
}
type Purchase struct {
	Cycle    string `json:"cycle"`
	Request  string `json:"request_id"`
	Price    int64  `json:"points"`
	Expected int64  `json:"expected_expiry"`
	Revision int64  `json:"revision"`
}

func CanPurchase(u *ent.User) bool { return u != nil && u.ID != 1 && regular(u.Edges.Group) }
func regular(g *ent.Group) bool {
	return g != nil && g.ID != 1 && g.ID != 3 && g.DeletedAt == nil && g.Permissions != nil &&
		!g.Permissions.Enabled(int(types.GroupPermissionIsAdmin)) &&
		!g.Permissions.Enabled(int(types.GroupPermissionIsAnonymous)) &&
		!g.Permissions.Enabled(int(types.GroupPermissionIgnoreFileOwnership))
}

func (s Store) SaleGroups(ctx context.Context, def int) ([]GroupChoice, error) {
	gs, e := s.DB.Group.Query().All(ctx)
	out := []GroupChoice{}
	for _, g := range gs {
		if g.ID != def && g.ID != 2 && regular(g) {
			out = append(out, GroupChoice{g.ID, g.Name, g.MaxStorage})
		}
	}
	return out, e
}

func (s Store) insertID(ctx context.Context, q string, args ...any) (int64, error) {
	if s.Dialect == conf.PostgresDB {
		var id int64
		err := s.One(ctx, q+" RETURNING id", args, &id)
		return id, err
	}
	r, e := s.DB.ExecContext(ctx, s.bind(q), args...)
	if e != nil {
		return 0, e
	}
	return r.LastInsertId()
}

func (s Store) validateGroupPlan(ctx context.Context, p Plan, def int) error {
	if p.GB != 0 || p.Points != 0 || p.Cents != 0 || p.GroupID <= 3 || p.GroupID == def || strings.TrimSpace(p.Title) == "" || !p.validMembershipPrices() {
		return ErrPeriod
	}

	g, e := s.DB.Group.Get(ctx, p.GroupID)
	if e != nil || !regular(g) {
		return ErrGroup
	}
	return nil
}

func (s Store) Publish(ctx context.Context, p Plan, def int) error {
	if p.GB != 0 || p.Points != 0 {
		return s.publishQuota(ctx, p)
	}
	return s.Txn(ctx, func(t Store) error {
		if err := t.validateGroupPlan(ctx, p, def); err != nil {
			return err
		}
		id, e := t.insertID(ctx, "INSERT INTO disk_plans(title,gb,cents,instructions,active,created_ms) VALUES(?,0,0,?,1,?)", p.Title, p.Instructions, time.Now().UnixMilli())
		if e != nil {
			return e
		}
		if err := t.savePrices(ctx, id, p); err != nil {
			return err
		}
		return t.exec(ctx, "INSERT INTO opd_group_plans(plan_id,gid,monthly,yearly) VALUES(?,?,?,?)", id, p.GroupID, p.Monthly, p.Yearly)
	})
}

func (s Store) Subscription(ctx context.Context, uid int) (Subscription, error) {
	var a Subscription
	e := s.One(ctx, "SELECT m.gid,m.ends_ms FROM opd_memberships m JOIN users u ON u.id=m.uid WHERE m.uid=? AND u.group_users=m.gid", []any{uid}, &a.GroupID, &a.Expires)
	if errors.Is(e, sql.ErrNoRows) {
		return Subscription{}, nil
	}
	if e != nil {
		return a, e
	}
	g, e := s.DB.Group.Get(ctx, a.GroupID)
	if e == nil {
		a.GroupName = g.Name
	}
	return a, e
}

// Use the same calendar and month-end rule on every server.
func extend(at int64, months int) int64 {
	a := time.UnixMilli(at).In(time.FixedZone("CST", 8*3600))
	last := time.Date(a.Year(), a.Month()+time.Month(months)+1, 0, a.Hour(), a.Minute(), a.Second(), a.Nanosecond(), a.Location())
	return last.AddDate(0, 0, min(a.Day(), last.Day())-last.Day()).UnixMilli()
}
func (s Store) lockBuyer(ctx context.Context, uid int) (int, error) {
	q := "SELECT group_users FROM users WHERE id=? AND deleted_at IS NULL AND status='active'"
	// An empty database type also selects SQLite in a default installation.
	switch s.Dialect {
	case conf.MySqlDB, conf.MariaDB, conf.PostgresDB:
		q += " FOR UPDATE"
	}
	var gid int
	e := s.One(ctx, q, []any{uid}, &gid)
	return gid, e
}
func (s Store) restore(ctx context.Context, uid, gid, prev, def int) error {
	g, e := s.DB.Group.Get(ctx, prev)
	if e != nil && !ent.IsNotFound(e) {
		return e
	}
	if !regular(g) {
		prev = def
		g, e = s.DB.Group.Get(ctx, prev)
		if e != nil || !regular(g) {
			prev = 2
		}
	}
	// A manual reassignment wins over automatic restoration.
	_, e = s.DB.ExecContext(ctx, s.bind("UPDATE users SET group_users=? WHERE id=? AND group_users=?"), prev, uid, gid)
	return e
}
func (s Store) expire(ctx context.Context, uid, def int, now int64) error {
	var gid, prev int
	var end int64
	e := s.One(ctx, "SELECT gid,prior_gid,ends_ms FROM opd_memberships WHERE uid=? AND ends_ms<=?", []any{uid, now}, &gid, &prev, &end)
	if errors.Is(e, sql.ErrNoRows) {
		return nil
	}
	if e != nil {
		return e
	}
	if e = s.exec(ctx, "DELETE FROM opd_memberships WHERE uid=? AND ends_ms=?", uid, end); e != nil {
		return e
	}
	return s.restore(ctx, uid, gid, prev, def)
}
func (s Store) ExpireDue(ctx context.Context, def int, now int64) error {
	rows, e := s.Rows(ctx, "SELECT uid FROM opd_memberships WHERE ends_ms<=? ORDER BY ends_ms LIMIT 500", now)
	if e != nil {
		return e
	}
	var ids []int
	for rows.Next() {
		var id int
		if e = rows.Scan(&id); e != nil {
			rows.Close()
			return e
		}
		ids = append(ids, id)
	}
	rows.Close()
	if e = rows.Err(); e != nil {
		return e
	}
	for _, id := range ids {
		if e = s.Txn(ctx, func(t Store) error { return t.expire(ctx, id, def, now) }); e != nil && !errors.Is(e, ErrConflict) {
			return e
		}
	}
	return nil
}

func (s Store) Purchase(ctx context.Context, uid, def int, plan int64, p Purchase, now int64) error {
	if len(p.Request) < 16 || len(p.Request) > 64 || p.Price <= 0 || p.Expected < 0 || p.Revision < 0 {
		return ErrConflict
	}
	if p.Cycle == "quota" {
		return s.buyQuota(ctx, uid, plan, p, now)
	}
	return s.Txn(ctx, func(t Store) error {
		if e := t.expire(ctx, uid, def, now); e != nil {
			return e
		}
		current, e := t.lockBuyer(ctx, uid)
		if e != nil {
			return e
		}
		old, e := t.DB.Group.Get(ctx, current)
		if e != nil || !regular(old) || uid == 1 {
			return ErrCurrent
		}
		var gid int
		var title, desc string
		var monthly, yearly int64
		e = t.One(ctx, "SELECT g.gid,g.monthly,g.yearly,p.title,p.instructions FROM opd_group_plans g JOIN disk_plans p ON p.id=g.plan_id LEFT JOIN opd_plan_versions v ON v.plan_id=p.id WHERE p.id=? AND p.active=1 AND COALESCE(v.revision,0)=?", []any{plan, p.Revision}, &gid, &monthly, &yearly, &title, &desc)
		if errors.Is(e, sql.ErrNoRows) {
			return ErrPlanChanged
		}
		if e != nil {
			return e
		}
		target, e := t.DB.Group.Get(ctx, gid)
		if e != nil || gid <= 3 || gid == def || !regular(target) {
			return ErrGroup
		}
		months, price, term := 1, monthly, "月付"
		if p.Cycle == "year" {
			months, price, term = 12, yearly, "年付"
		} else if p.Cycle != "month" {
			return ErrPeriod
		}
		if price <= 0 || price != p.Price {
			return ErrPeriod
		}
		w, e := t.membershipWindow(ctx, uid, current, gid, months, p.Expected, now)
		if e != nil {
			return e
		}
		ref := fmt.Sprintf("membership/%d/%s", uid, p.Request)
		if e = t.post(ctx, uid, ref, "用户组套餐 · "+title+" · "+term, -price, 0); e != nil {
			return e
		}
		oid, e := t.insertID(ctx, "INSERT INTO disk_orders(buyer,plan_id,title,gb,cents,instructions,state,created_ms,changed_ms) VALUES(?,?,?,0,0,?,'paid',?,?)", uid, plan, title, desc, now, now)
		if e != nil {
			return e
		}
		return t.grantMembership(ctx, uid, current, gid, oid, target.Name, p.Cycle, title, term, price, fmt.Sprintf("%d 积分", price), w)
	})
}

type window struct {
	active            int
	end, start, until int64
}

func (t Store) membershipWindow(ctx context.Context, uid, current, gid, months int, expected, now int64) (window, error) {
	var active, prev int
	var end int64
	e := t.One(ctx, "SELECT gid,prior_gid,ends_ms FROM opd_memberships WHERE uid=?", []any{uid}, &active, &prev, &end)
	if e != nil && !errors.Is(e, sql.ErrNoRows) {
		return window{}, e
	}
	if active != 0 && current != active {
		if e = t.exec(ctx, "DELETE FROM opd_memberships WHERE uid=? AND ends_ms=?", uid, end); e != nil {
			return window{}, e
		}
		active, end = 0, 0
	}
	if expected >= 0 && end != expected {
		return window{}, ErrConflict
	}
	if active != 0 && active != gid || active == 0 && current == gid {
		return window{}, ErrCurrent
	}
	start := max(end, now)
	until := extend(start, months)
	if until > extend(now, 120) {
		return window{}, ErrPeriod
	}
	return window{active, end, start, until}, nil
}
func (t Store) grantMembership(ctx context.Context, uid, current, gid int, oid int64, name, cycle, title, term string, price int64, paid string, w window) error {
	active, end, start, until := w.active, w.end, w.start, w.until
	if e := t.exec(ctx, "INSERT INTO opd_group_orders(order_id,gid,group_name,cycle,points,starts_ms,ends_ms) VALUES(?,?,?,?,?,?,?)", oid, gid, name, cycle, price, start, until); e != nil {
		return e
	}
	if e := t.receipt(ctx, uid, fmt.Sprint(oid), title+" · "+term, paid); e != nil {
		return e
	}
	if active != 0 {
		return t.exec(ctx, "UPDATE opd_memberships SET ends_ms=? WHERE uid=? AND gid=? AND ends_ms=?", until, uid, gid, end)
	}
	if e := t.exec(ctx, "INSERT INTO opd_memberships(uid,gid,prior_gid,ends_ms) VALUES(?,?,?,?)", uid, gid, current, until); e != nil {
		return e
	}
	return t.exec(ctx, "UPDATE users SET group_users=? WHERE id=? AND group_users=?", gid, uid, current)
}

func (s Store) refundGroup(ctx context.Context, actor int, id int64, def int, now int64) error {
	return s.Txn(ctx, func(t Store) error {
		var uid, gid, prev int
		var points, start, end int64
		e := t.One(ctx, "SELECT o.buyer,g.gid,m.prior_gid,g.points,g.starts_ms,g.ends_ms FROM disk_orders o JOIN opd_group_orders g ON g.order_id=o.id JOIN opd_memberships m ON m.uid=o.buyer AND m.gid=g.gid AND m.ends_ms=g.ends_ms WHERE o.id=? AND o.state='paid' AND g.ends_ms>?", []any{id, now}, &uid, &gid, &prev, &points, &start, &end)
		if e != nil {
			return ErrRefund
		}
		current, e := t.lockBuyer(ctx, uid)
		if e != nil || current != gid {
			return ErrRefund
		}
		if e = t.exec(ctx, "UPDATE disk_orders SET state='refunded',operator_id=?,changed_ms=? WHERE id=? AND state='paid'", actor, now, id); e != nil {
			return e
		}
		if points > 0 {
			if e = t.post(ctx, uid, fmt.Sprintf("membership-refund/%d", id), fmt.Sprintf("用户组套餐退款 #%d", id), points, 0); e != nil {
				return e
			}
		}
		if start > now {
			return t.exec(ctx, "UPDATE opd_memberships SET ends_ms=? WHERE uid=? AND ends_ms=?", start, uid, end)
		}
		if e = t.exec(ctx, "DELETE FROM opd_memberships WHERE uid=? AND ends_ms=?", uid, end); e != nil {
			return e
		}
		return t.restore(ctx, uid, gid, prev, def)
	})
}
