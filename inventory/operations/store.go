// Package operations stores the community site's orders, moderation queue and audit history.
package operations

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/cloudreve/Cloudreve/v4/ent"
	"github.com/cloudreve/Cloudreve/v4/pkg/conf"
)

type Store struct {
	DB      *ent.Client
	Dialect conf.DBType
}

var ErrConflict = errors.New("record unavailable or state changed")

// The only SQL assembled here is application-defined. User input is bound separately.
func (s Store) bind(q string) string {
	if s.Dialect != conf.PostgresDB {
		return q
	}
	for i := 1; strings.Contains(q, "?"); i++ {
		q = strings.Replace(q, "?", "$"+strconv.Itoa(i), 1)
	}
	return q
}

func (s Store) Migrate(ctx context.Context) error {
	id := "INTEGER PRIMARY KEY AUTOINCREMENT"
	switch s.Dialect {
	case conf.PostgresDB:
		id = "BIGSERIAL PRIMARY KEY"
	case conf.MySqlDB, conf.MariaDB:
		id = "BIGINT PRIMARY KEY AUTO_INCREMENT"
	}
	for _, ddl := range []string{
		`CREATE TABLE IF NOT EXISTS opd_sponsor_manual (
 id %s,uid BIGINT NOT NULL,cents BIGINT NOT NULL,actor BIGINT NOT NULL,
 request_ref VARCHAR(64) NOT NULL,created_ms BIGINT NOT NULL,revoked_ms BIGINT NOT NULL DEFAULT 0,
 revoked_by BIGINT NOT NULL DEFAULT 0,UNIQUE(actor,request_ref))`,
		`CREATE TABLE IF NOT EXISTS disk_plans (
 id %s, title VARCHAR(80) NOT NULL, gb INTEGER NOT NULL, cents INTEGER NOT NULL,
 instructions TEXT NOT NULL, active INTEGER NOT NULL, created_ms BIGINT NOT NULL)`,
		`CREATE TABLE IF NOT EXISTS disk_orders (
 id %s, buyer BIGINT NOT NULL, plan_id BIGINT NOT NULL, title VARCHAR(80) NOT NULL,
 gb INTEGER NOT NULL,cents INTEGER NOT NULL,instructions TEXT NOT NULL,
 state VARCHAR(20) NOT NULL,created_ms BIGINT NOT NULL, changed_ms BIGINT NOT NULL,
 operator_id BIGINT NOT NULL DEFAULT 0, pending_key VARCHAR(64) UNIQUE)`,
		`CREATE TABLE IF NOT EXISTS disk_reports (
 id %s,reporter BIGINT NOT NULL,share_id BIGINT NOT NULL,share_code VARCHAR(128) NOT NULL,
 owner_id BIGINT NOT NULL, target_name TEXT NOT NULL,reason VARCHAR(30) NOT NULL,
 details TEXT NOT NULL,state VARCHAR(20) NOT NULL, reply TEXT NOT NULL,
 created_ms BIGINT NOT NULL,changed_ms BIGINT NOT NULL,operator_id BIGINT NOT NULL DEFAULT 0,
 UNIQUE(reporter,share_id))`,
		`CREATE TABLE IF NOT EXISTS disk_events (
 id %s,actor BIGINT NOT NULL,category VARCHAR(30) NOT NULL,action_name VARCHAR(80) NOT NULL,
 target_id VARCHAR(128) NOT NULL,outcome VARCHAR(20) NOT NULL,ip VARCHAR(64) NOT NULL,
 created_ms BIGINT NOT NULL)`,
	} {
		if _, err := s.DB.ExecContext(ctx, fmt.Sprintf(ddl, id)); err != nil {
			return err
		}
	}
	for _, ddl := range []string{
		"CREATE TABLE IF NOT EXISTS opd_sponsor_names(uid BIGINT PRIMARY KEY)",
		"CREATE TABLE IF NOT EXISTS opd_plan_prices(plan_id BIGINT PRIMARY KEY, monthly BIGINT NOT NULL, yearly BIGINT NOT NULL, quota BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_checkout(code VARCHAR(48) PRIMARY KEY, order_id BIGINT UNIQUE NOT NULL, uid BIGINT NOT NULL, request_id VARCHAR(64) NOT NULL, gid BIGINT NOT NULL, cycle VARCHAR(8) NOT NULL, original_gid BIGINT NOT NULL, UNIQUE(uid,request_id))",
		"CREATE TABLE IF NOT EXISTS opd_plan_versions(plan_id BIGINT PRIMARY KEY, revision BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_quota_plans(plan_id BIGINT PRIMARY KEY,points BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_quota_orders(order_id BIGINT PRIMARY KEY,points BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_mail_outbox(ref VARCHAR(160) PRIMARY KEY,uid BIGINT NOT NULL,kind VARCHAR(16) NOT NULL,product VARCHAR(180) NOT NULL,amount VARCHAR(64) NOT NULL,due BIGINT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0)",
		"CREATE TABLE IF NOT EXISTS opd_quota_alerts(uid BIGINT PRIMARY KEY,sent_ms BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_group_plans(plan_id BIGINT PRIMARY KEY,gid BIGINT NOT NULL,monthly BIGINT NOT NULL,yearly BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_group_orders(order_id BIGINT PRIMARY KEY,gid BIGINT NOT NULL,group_name TEXT NOT NULL,cycle VARCHAR(8) NOT NULL,points BIGINT NOT NULL,starts_ms BIGINT NOT NULL,ends_ms BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_memberships(uid BIGINT PRIMARY KEY,gid BIGINT NOT NULL,prior_gid BIGINT NOT NULL,ends_ms BIGINT NOT NULL)",
	} {
		if _, e := s.DB.ExecContext(ctx, ddl); e != nil {
			return e
		}
	}
	return s.migrateDrive(ctx, id)
}

func (s Store) exec(ctx context.Context, q string, args ...any) error {
	result, err := s.DB.ExecContext(ctx, s.bind(q), args...)
	if err != nil {
		if ent.IsConstraintError(err) || strings.Contains(strings.ToLower(err.Error()), "unique constraint") || strings.Contains(err.Error(), "Duplicate entry") {
			return ErrConflict
		}
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n == 0 {
		return ErrConflict
	}
	return err
}

type Plan struct {
	MonthlyCents int64  `json:"monthly_cents"`
	YearlyCents  int64  `json:"yearly_cents"`
	QuotaCents   int64  `json:"quota_cents"`
	Channel      string `json:"channel,omitempty"`
	PrimaryPrice string `json:"primary_price,omitempty"`
	Revision     int64  `json:"revision"`
	Points       int64  `json:"points"`
	GroupID      int    `json:"group_id"`
	GroupName    string `json:"group_name"`
	Capacity     int64  `json:"capacity"`
	Monthly      int64  `json:"monthly"`
	Yearly       int64  `json:"yearly"`
	ID           int64  `json:"id"`
	Title        string `json:"title"`
	GB           int    `json:"gb"`
	Cents        int    `json:"cents"`
	Instructions string `json:"instructions"`
}

func (s Store) Plans(ctx context.Context) ([]Plan, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT p.id,p.title,p.gb,p.cents,p.instructions,COALESCE(g.gid,0),COALESCE(g.monthly,0),COALESCE(g.yearly,0),COALESCE(q.points,0),COALESCE(v.revision,0),COALESCE(a.monthly,0),COALESCE(a.yearly,0),COALESCE(a.quota,0) FROM disk_plans p LEFT JOIN opd_plan_prices a ON a.plan_id=p.id LEFT JOIN opd_plan_versions v ON v.plan_id=p.id LEFT JOIN opd_quota_plans q ON q.plan_id=p.id LEFT JOIN opd_group_plans g ON g.plan_id=p.id WHERE p.active=1 ORDER BY p.id DESC")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	plans := []Plan{}
	for rows.Next() {
		var p Plan
		if err := rows.Scan(&p.ID, &p.Title, &p.GB, &p.Cents, &p.Instructions, &p.GroupID, &p.Monthly, &p.Yearly, &p.Points, &p.Revision, &p.MonthlyCents, &p.YearlyCents, &p.QuotaCents); err != nil {
			return nil, err
		}
		plans = append(plans, p)
	}
	return plans, rows.Err()
}

func (s Store) AddPlan(ctx context.Context, p Plan) error {
	return s.exec(ctx, "INSERT INTO disk_plans(title,gb,cents,instructions,active,created_ms) VALUES(?,?,?,?,1,?)", p.Title, p.GB, p.Cents, p.Instructions, time.Now().UnixMilli())
}
func (s Store) Retire(ctx context.Context, id int64) error {
	return s.exec(ctx, "UPDATE disk_plans SET active=0 WHERE id=? AND active=1", id)
}

// Capture the price and terms in one statement. A retired plan cannot be ordered.
func (s Store) Order(ctx context.Context, user int, plan, revision int64) error {
	now := time.Now().UnixMilli()
	return s.exec(ctx, `INSERT INTO disk_orders(buyer,plan_id,title,gb,cents,instructions,state,created_ms,changed_ms,pending_key)
 SELECT ?,id,title,gb,cents,instructions,'pending',?,?,? FROM disk_plans p LEFT JOIN opd_plan_versions v ON v.plan_id=p.id WHERE p.id=? AND active=1 AND gb>0 AND cents>0 AND COALESCE(v.revision,0)=?`, user, now, now, fmt.Sprintf("%d/%d", user, plan), plan, revision)
}

// Paid orders are the storage entitlement. Conditional transitions prevent
// duplicate confirmations, and a refund removes only the corresponding pack.
func (s Store) ChangeOrder(ctx context.Context, actor int, id int64, state string, admin bool) error {
	q := "UPDATE disk_orders SET state=?,changed_ms=?,operator_id=?,pending_key=NULL WHERE id=? AND state=?"
	from := "pending"
	if state == "refunded" {
		from = "paid"
	}
	args := []any{state, time.Now().UnixMilli(), actor, id, from}
	if !admin {
		if state != "cancelled" {
			return ErrConflict
		}
		q += " AND buyer=?"
		args = append(args, actor)
	} else if state != "paid" && state != "cancelled" && state != "refunded" {
		return ErrConflict
	}
	if state == "refunded" {
		var current string
		if e := s.One(ctx, "SELECT state FROM disk_orders WHERE id=?", []any{id}, &current); e != nil {
			return e
		}
		if current == "review" {
			return s.exec(ctx, "UPDATE disk_orders SET state='refunded',operator_id=?,changed_ms=? WHERE id=? AND state='review'", actor, time.Now().UnixMilli(), id)
		}
		var count int
		if err := s.One(ctx, "SELECT COUNT(*) FROM opd_quota_orders WHERE order_id=?", []any{id}, &count); err != nil {
			return err
		}
		if count > 0 {
			return s.refundQuota(ctx, actor, id)
		}
		if err := s.One(ctx, "SELECT COUNT(*) FROM opd_group_orders WHERE order_id=?", []any{id}, &count); err != nil {
			return err
		}
		if count > 0 {
			return s.refundGroup(ctx, actor, id, 2, time.Now().UnixMilli())
		}
	}
	if state == "paid" {
		return s.Txn(ctx, func(t Store) error {
			if e := t.exec(ctx, q, args...); e != nil {
				return e
			}
			var buyer, cents int
			var title string
			if e := t.One(ctx, "SELECT buyer,title,cents FROM disk_orders WHERE id=?", []any{id}, &buyer, &title, &cents); e != nil {
				return e
			}
			return t.receipt(ctx, buyer, fmt.Sprint(id), title, fmt.Sprintf("¥%d.%02d", cents/100, cents%100))
		})
	}
	return s.exec(ctx, q, args...)
}

func ExtraBytes(ctx context.Context, db *ent.Client, user int) (int64, error) {
	if user <= 0 {
		return 0, nil
	}
	// Numeric user IDs come from the authenticated Ent entity.
	rows, err := db.QueryContext(ctx, "SELECT COALESCE(SUM(gb),0) FROM disk_orders WHERE state='paid' AND buyer="+strconv.Itoa(user))
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return 0, err
		}
		return 0, sql.ErrNoRows
	}
	var gb int64
	if err := rows.Scan(&gb); err != nil {
		return 0, err
	}
	if gb < 0 || gb >= (1<<33) {
		return 0, fmt.Errorf("invalid capacity")
	}
	return gb << 30, nil
}

type Report struct {
	Reason  string `json:"reason"`
	Details string `json:"details"`
}

func (s Store) ReportShare(ctx context.Context, reporter, share, owner int, code, target string, r Report) error {
	now := time.Now().UnixMilli()
	return s.exec(ctx, `INSERT INTO disk_reports(reporter,share_id,owner_id,share_code,target_name,reason,details,state,reply,created_ms,changed_ms)
 VALUES(?,?,?,?,?,?,?,'pending','',?,?)`, reporter, share, owner, code, target, r.Reason, r.Details, now, now)
}

// The report cannot be closed as disabled unless disabling the link also commits.
func (s Store) Review(ctx context.Context, actor int, id int64, state, reply string) error {
	if state != "dismissed" && state != "disabled" && state != "resolved" {
		return ErrConflict
	}
	tx, err := s.DB.Tx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	t := Store{tx.Client(), s.Dialect}
	if err = t.exec(ctx, `UPDATE disk_reports SET state=?,reply=?,operator_id=?,changed_ms=? WHERE id=? AND state='pending'`, state, reply, actor, time.Now().UnixMilli(), id); err != nil {
		return err
	}
	if state == "disabled" {
		rows, err := t.DB.QueryContext(ctx, s.bind("SELECT share_id FROM disk_reports WHERE id=?"), id)
		if err != nil {
			return err
		}
		var share int
		if !rows.Next() {
			rows.Close()
			return ErrConflict
		}
		err = rows.Scan(&share)
		rows.Close()
		if err != nil {
			return err
		}
		if err = tx.Share.DeleteOneID(share).Exec(ctx); err != nil && !ent.IsNotFound(err) {
			return err
		}
		_, err = t.DB.ExecContext(ctx, s.bind(`UPDATE disk_reports SET state='disabled',reply=?,operator_id=?,changed_ms=? WHERE share_id=? AND state='pending'`), reply, actor, time.Now().UnixMilli(), share)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s Store) Log(ctx context.Context, actor int, category, action, target, result, ip string) error {
	return s.exec(ctx, `INSERT INTO disk_events(actor,category,action_name,target_id,outcome,ip,created_ms) VALUES (?,?,?,?,?,?,?)`, actor, category, action, target, result, ip, time.Now().UnixMilli())
}

type Filter struct {
	Page                   int
	User                   int
	Query, State, Category string
	Start, End             int64
}
type Page struct {
	Items []map[string]any `json:"items"`
	Total int              `json:"total"`
}

const PageSize = 15

// Columns and filter expressions are selected only from these fixed queries.
func (s Store) List(ctx context.Context, kind string, f Filter) (Page, error) {
	var cols, from, actor, state, search string
	switch kind {
	case "orders":
		cols = "r.id,r.title,r.gb,r.cents,r.instructions,r.state,r.created_ms,r.changed_ms,r.operator_id,x.code AS payment_code,m.group_name,COALESCE(m.cycle,NULLIF(x.cycle,'quota')) AS cycle,COALESCE(m.points,q.points) AS points,m.starts_ms,m.ends_ms"
		from = "disk_orders"
		actor = "buyer"
		state = "state"
		search = "r.title"
	case "reports":
		cols = "r.id,r.share_code,r.owner_id,r.target_name,r.reason,r.details,r.state,r.reply,r.created_ms,r.changed_ms,r.operator_id"
		from = "disk_reports"
		actor = "reporter"
		state = "state"
		search = "r.target_name"
	case "events":
		cols = "r.id,r.category,r.action_name,r.target_id,r.outcome,r.ip,r.created_ms"
		from = "disk_events"
		actor = "actor"
		state = "outcome"
		search = "r.action_name"
	default:
		return Page{}, ErrConflict
	}
	base := " FROM " + from + " r LEFT JOIN users u ON u.id=r." + actor
	if kind == "orders" {
		base += " LEFT JOIN opd_checkout x ON x.order_id=r.id LEFT JOIN opd_group_orders m ON m.order_id=r.id LEFT JOIN opd_quota_orders q ON q.order_id=r.id"
	}
	base += " WHERE 1=1"
	args := []any{}
	add := func(cond string, v any) { base += " AND " + cond; args = append(args, v) }
	if f.User > 0 {
		add("r."+actor+"=?", f.User)
	}
	if f.State != "" {
		add("r."+state+"=?", f.State)
	}
	if f.Category != "" && kind == "events" {
		add("r.category=?", f.Category)
	}
	if f.Start > 0 {
		add("r.created_ms>=?", f.Start)
	}
	if f.End > 0 {
		add("r.created_ms<?", f.End)
	}
	if f.Query != "" {
		term := "%" + strings.ToLower(f.Query) + "%"
		base += " AND (LOWER(" + search + ") LIKE ? OR LOWER(u.nick) LIKE ?"
		args = append(args, term, term)
		if kind == "orders" {
			base += " OR x.code=?"
			args = append(args, f.Query)
		}
		if kind == "reports" {
			base += " OR r.share_code=? OR LOWER(r.details) LIKE ?"
			args = append(args, f.Query, term)
		}
		if kind == "events" {
			base += " OR r.target_id=? OR r.ip=?"
			args = append(args, f.Query, f.Query)
		}
		if n, err := strconv.ParseInt(strings.TrimPrefix(f.Query, "#"), 10, 64); err == nil {
			base += " OR r.id=? OR r." + actor + "=?"
			args = append(args, n, n)
		}
		base += ")"
	}
	page := Page{Items: []map[string]any{}}
	count, err := s.DB.QueryContext(ctx, s.bind("SELECT COUNT(*)"+base), args...)
	if err != nil {
		return page, err
	}
	if !count.Next() {
		count.Close()
		return page, sql.ErrNoRows
	}
	err = count.Scan(&page.Total)
	count.Close()
	if err != nil {
		return page, err
	}
	q := "SELECT " + cols + ",r." + actor + " AS user_id,COALESCE(u.nick,'') AS nickname" + base + " ORDER BY r.id DESC LIMIT ? OFFSET ?"
	rows, err := s.DB.QueryContext(ctx, s.bind(q), append(args, PageSize, (f.Page-1)*PageSize)...)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	names, err := rows.Columns()
	if err != nil {
		return page, err
	}
	for rows.Next() {
		vals := make([]any, len(names))
		ptrs := make([]any, len(names))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return page, err
		}
		item := make(map[string]any, len(names))
		for i, k := range names {
			v := vals[i]
			if b, ok := v.([]byte); ok {
				v = string(b)
			}
			item[k] = v
		}
		page.Items = append(page.Items, item)
	}
	return page, rows.Err()
}
