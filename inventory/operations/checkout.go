package operations

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/cloudreve/Cloudreve/v4/ent"
)

func validPrice(v int64) bool { return v >= 0 && v <= 99999999 }
func (p Plan) validMembershipPrices() bool {
	return p.QuotaCents == 0 && validPrice(p.Monthly) && validPrice(p.Yearly) && validPrice(p.MonthlyCents) && validPrice(p.YearlyCents) &&
		(p.Monthly+p.Yearly+p.MonthlyCents+p.YearlyCents) > 0
}
func (p Plan) validQuotaPrices() bool {
	return p.MonthlyCents == 0 && p.YearlyCents == 0 && validPrice(p.Points) && validPrice(p.QuotaCents) && p.Points+p.QuotaCents > 0
}
func (t Store) savePrices(ctx context.Context, id int64, p Plan) error {
	if _, e := t.DB.ExecContext(ctx, t.bind("DELETE FROM opd_plan_prices WHERE plan_id=?"), id); e != nil {
		return e
	}
	if p.MonthlyCents+p.YearlyCents+p.QuotaCents == 0 {
		return nil
	}
	return t.exec(ctx, "INSERT INTO opd_plan_prices(plan_id,monthly,yearly,quota) VALUES(?,?,?,?)", id, p.MonthlyCents, p.YearlyCents, p.QuotaCents)
}

func IsShop(plan string) bool {
	return strings.HasPrefix(plan, "speed:") && strings.HasSuffix(plan, ":shop")
}

type Checkout struct {
	Cycle    string `json:"cycle"`
	Request  string `json:"request_id"`
	Revision int64  `json:"revision"`
	Expected int64  `json:"expected_expiry"`
	PlanID   int64  `json:"plan_id"`
}

func termFor(cycle string) (int, string) {
	if cycle == "month" {
		return 1, "月付"
	}
	if cycle == "year" {
		return 12, "年付"
	}
	return 0, ""
}

var errReview = errors.New("付款时账号权益发生变化，需要核对")

type orderSnapshot struct {
	id, gb, cents      int64
	uid, gid, original int
	cycle, title, desc string
}
type eligibility struct {
	current int
	group   string
	w       window
}

// Check the same entitlement rules before checkout and again after payment.
// A renewal of this very group can safely extend the new expiry.
func (t Store) eligible(ctx context.Context, o orderSnapshot, def int, expected, now int64) (eligibility, error) {
	var a eligibility
	if o.cycle != "quota" {
		if e := t.expire(ctx, o.uid, def, now); e != nil {
			return a, e
		}
	}
	current, e := t.lockBuyer(ctx, o.uid)
	if errors.Is(e, sql.ErrNoRows) {
		return a, errReview
	}
	if e != nil {
		return a, e
	}
	a.current = current
	old, e := t.DB.Group.Get(ctx, current)
	if ent.IsNotFound(e) {
		return a, errReview
	}
	if e != nil {
		return a, e
	}
	if o.cycle == "quota" {
		extra, e := ExtraBytes(ctx, t.DB, o.uid)
		if e != nil {
			return a, e
		}
		if o.gb < 1 || o.gb > 1048576 || o.gid != 0 || old.MaxStorage < 0 || math.MaxInt64-old.MaxStorage-extra < o.gb<<30 {
			return a, errReview
		}
		return a, nil
	}
	months, _ := termFor(o.cycle)
	if months == 0 || o.uid == 1 || !regular(old) || o.gid <= 3 || o.gid == def || o.gb != 0 {
		return a, errReview
	}
	if o.original != 0 && current != o.original && current != o.gid {
		return a, errReview
	}
	target, e := t.DB.Group.Get(ctx, o.gid)
	if ent.IsNotFound(e) {
		return a, errReview
	}
	if e != nil {
		return a, e
	}
	if !regular(target) {
		return a, errReview
	}
	a.group = target.Name
	a.w, e = t.membershipWindow(ctx, o.uid, current, o.gid, months, expected, now)
	return a, e
}

// Capture the payable amount and the entitlement before leaving for the gateway.
// Waiting orders cannot be confirmed through the old manual payment endpoint.
func (s Store) StartCheckout(ctx context.Context, c Charge, in Checkout, def int) error {
	if !IsShop(c.Plan) || c.Points != 0 || c.Cents <= 0 || in.PlanID <= 0 || in.Expected < 0 || in.Revision < 0 || len(in.Request) < 16 || len(in.Request) > 64 || strings.Trim(in.Request, "0123456789abcdef") != "" {
		return ErrConflict
	}
	return s.Txn(ctx, func(t Store) error {
		now := time.Now().UnixMilli()
		o := orderSnapshot{uid: c.UID, cycle: in.Cycle}
		var monthly, yearly, quota int64
		e := t.One(ctx, `SELECT p.gb,p.title,p.instructions,COALESCE(g.gid,0),a.monthly,a.yearly,a.quota
 FROM disk_plans p JOIN opd_plan_prices a ON a.plan_id=p.id
 LEFT JOIN opd_group_plans g ON g.plan_id=p.id LEFT JOIN opd_plan_versions v ON v.plan_id=p.id
 WHERE p.id=? AND p.active=1 AND COALESCE(v.revision,0)=?`, []any{in.PlanID, in.Revision}, &o.gb, &o.title, &o.desc, &o.gid, &monthly, &yearly, &quota)
		if errors.Is(e, sql.ErrNoRows) {
			return ErrPlanChanged
		}
		if e != nil {
			return e
		}
		if map[string]int64{"month": monthly, "year": yearly, "quota": quota}[in.Cycle] != c.Cents {
			return ErrPeriod
		}
		a, e := t.eligible(ctx, o, def, in.Expected, now)
		if errors.Is(e, errReview) {
			return ErrCurrent
		}
		if e != nil {
			return e
		}
		if e = t.StartCharge(ctx, c); e != nil {
			return e
		}
		oid, e := t.insertID(ctx, "INSERT INTO disk_orders(buyer,plan_id,title,gb,cents,instructions,state,created_ms,changed_ms) VALUES(?,?,?,?,?,?,'awaiting',?,?)", o.uid, in.PlanID, o.title, o.gb, c.Cents, o.desc, now, now)
		if e != nil {
			return e
		}
		return t.exec(ctx, "INSERT INTO opd_checkout(code,order_id,uid,request_id,gid,cycle,original_gid) VALUES(?,?,?,?,?,?,?)", c.Code, oid, o.uid, in.Request, o.gid, o.cycle, a.current)
	})
}

// Claim the gateway transaction and grant exactly once in the same transaction.
// Replayed callbacks only acknowledge the same trade. A later administrative
// reassignment must not be overwritten by a delayed callback.
func (s Store) SettleCheckout(ctx context.Context, c Charge, trade string, def int) error {
	if !IsShop(c.Plan) || trade == "" || len(trade) > 64 || c.UID <= 0 || c.Cents <= 0 {
		return ErrConflict
	}
	return s.Txn(ctx, func(t Store) error {
		var recorded string
		if e := t.One(ctx, "SELECT COALESCE(trade,'') FROM opd_charge WHERE code=? AND uid=? AND plan=? AND cents=? AND points=0", []any{c.Code, c.UID, c.Plan, c.Cents}, &recorded); e != nil {
			return e
		}
		ref := "speed/" + trade
		if recorded == ref {
			return nil
		}
		if e := t.exec(ctx, "UPDATE opd_charge SET trade=? WHERE code=? AND trade IS NULL", ref, c.Code); e != nil {
			return e
		}
		o := orderSnapshot{uid: c.UID, cents: c.Cents}
		if e := t.One(ctx, `SELECT r.id,r.gb,r.title,x.gid,x.cycle,x.original_gid FROM disk_orders r JOIN opd_checkout x ON x.order_id=r.id
 WHERE x.code=? AND x.uid=? AND r.buyer=x.uid AND r.cents=? AND r.state='awaiting'`, []any{c.Code, c.UID, c.Cents}, &o.id, &o.gb, &o.title, &o.gid, &o.cycle, &o.original); e != nil {
			return e
		}
		now := time.Now().UnixMilli()
		a, e := t.eligible(ctx, o, def, -1, now)
		if errors.Is(e, errReview) || errors.Is(e, ErrCurrent) || errors.Is(e, ErrPeriod) {
			return t.exec(ctx, "UPDATE disk_orders SET state='review',changed_ms=? WHERE id=? AND state='awaiting'", now, o.id)
		}
		if e != nil {
			return e
		}
		if e = t.exec(ctx, "UPDATE disk_orders SET state='paid',changed_ms=? WHERE id=? AND state='awaiting'", now, o.id); e != nil {
			return e
		}
		paid := fmt.Sprintf("¥%d.%02d", o.cents/100, o.cents%100)
		if o.cycle == "quota" {
			if e = t.exec(ctx, "INSERT INTO opd_quota_orders(order_id,points) VALUES(?,0)", o.id); e != nil {
				return e
			}
			return t.receipt(ctx, c.UID, fmt.Sprint(o.id), fmt.Sprintf("%s · +%d GB", o.title, o.gb), paid)
		}
		_, term := termFor(o.cycle)
		return t.grantMembership(ctx, o.uid, a.current, o.gid, o.id, a.group, o.cycle, o.title, term, 0, paid, a.w)
	})
}

func (s Store) CheckoutState(ctx context.Context, code string, uid int) (string, error) {
	var state string
	e := s.One(ctx, "SELECT r.state FROM disk_orders r JOIN opd_checkout x ON x.order_id=r.id WHERE x.code=? AND x.uid=?", []any{code, uid}, &state)
	return state, e
}
