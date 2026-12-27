package operations

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"github.com/cloudreve/Cloudreve/v4/pkg/conf"
	"strings"
	"time"
)

func (s Store) migrateDrive(ctx context.Context, id string) error {
	for _, q := range []string{
		"CREATE TABLE IF NOT EXISTS opd_traffic (uid BIGINT PRIMARY KEY, available BIGINT NOT NULL, purchased BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_traffic_orders (ref VARCHAR(128) PRIMARY KEY, uid BIGINT NOT NULL, gb BIGINT NOT NULL, points BIGINT NOT NULL, cents BIGINT NOT NULL, created_ms BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_reviews (root_id BIGINT PRIMARY KEY, digest VARCHAR(64) NOT NULL, decision VARCHAR(12) NOT NULL, reason VARCHAR(640) NOT NULL, actor BIGINT NOT NULL, revision BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_wallet (uid BIGINT PRIMARY KEY, balance BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_ledger (id " + id + ", uid BIGINT NOT NULL, ref VARCHAR(140) UNIQUE NOT NULL, delta BIGINT NOT NULL, details VARCHAR(240) NOT NULL, created_ms BIGINT NOT NULL, held INTEGER NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_charge (code VARCHAR(48) PRIMARY KEY, uid BIGINT NOT NULL, plan VARCHAR(96) NOT NULL, cents BIGINT NOT NULL, points BIGINT NOT NULL, trade VARCHAR(80) UNIQUE, created_ms BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_gift (digest VARCHAR(64) PRIMARY KEY, issuer BIGINT NOT NULL, points BIGINT NOT NULL, redeemed_by BIGINT NOT NULL DEFAULT 0, created_ms BIGINT NOT NULL, used_ms BIGINT NOT NULL DEFAULT 0)",
		"CREATE TABLE IF NOT EXISTS opd_prefs (slot VARCHAR(90) PRIMARY KEY, payload TEXT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_referral_codes (uid BIGINT PRIMARY KEY, code VARCHAR(16) UNIQUE NOT NULL, award_month INTEGER NOT NULL DEFAULT 0, awards INTEGER NOT NULL DEFAULT 0)",
		"CREATE TABLE IF NOT EXISTS opd_referrals (new_uid BIGINT PRIMARY KEY, inviter BIGINT NOT NULL, inviter_points BIGINT NOT NULL, welcome_points BIGINT NOT NULL, state VARCHAR(12) NOT NULL, created_ms BIGINT NOT NULL, settled_ms BIGINT NOT NULL DEFAULT 0, UNIQUE(inviter,new_uid))",
		"CREATE TABLE IF NOT EXISTS opd_rooms (code VARCHAR(48) PRIMARY KEY, owner_id BIGINT NOT NULL, member_id BIGINT NOT NULL, root_id BIGINT NOT NULL, title VARCHAR(100) NOT NULL, folder TEXT NOT NULL, access_mode VARCHAR(16) NOT NULL, price BIGINT NOT NULL, remaining INTEGER NOT NULL, expires BIGINT NOT NULL, active INTEGER NOT NULL, created_ms BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS opd_passes (code VARCHAR(48) NOT NULL, uid BIGINT NOT NULL, PRIMARY KEY(code,uid))",
	} {
		if _, err := s.DB.ExecContext(ctx, q); err != nil {
			return err
		}
	}
	return nil
}

func (s Store) Rows(ctx context.Context, q string, args ...any) (*sql.Rows, error) {
	return s.DB.QueryContext(ctx, s.bind(q), args...)
}
func (s Store) One(ctx context.Context, q string, args []any, out ...any) error {
	r, e := s.Rows(ctx, q, args...)
	if e != nil {
		return e
	}
	defer r.Close()
	if !r.Next() {
		if r.Err() != nil {
			return r.Err()
		}
		return sql.ErrNoRows
	}
	return r.Scan(out...)
}
func (s Store) Txn(ctx context.Context, fn func(Store) error) error {
	tx, e := s.DB.Tx(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if e = fn(Store{tx.Client(), s.Dialect}); e != nil {
		return e
	}
	return tx.Commit()
}
func (s Store) Put(ctx context.Context, slot, data string) error {
	q := "INSERT INTO opd_prefs(slot,payload) VALUES(?,?) ON CONFLICT(slot) DO UPDATE SET payload=excluded.payload"
	if s.Dialect == conf.MySqlDB || s.Dialect == conf.MariaDB {
		q = "INSERT INTO opd_prefs(slot,payload) VALUES(?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload)"
	}
	_, e := s.DB.ExecContext(ctx, s.bind(q), slot, data)
	return e
}
func (s Store) Lookup(ctx context.Context, slot string) (string, error) {
	var b string
	e := s.One(ctx, "SELECT payload FROM opd_prefs WHERE slot=?", []any{slot}, &b)
	if errors.Is(e, sql.ErrNoRows) {
		return "", nil
	}
	return b, e
}

var ErrFunds = errors.New("积分不足，请先充值")

type Entry struct {
	Delta, Time  int64
	Ref, Details string
	Held         int
	UID          int
}

func (s Store) Balance(ctx context.Context, uid int) (int64, error) {
	var b int64
	e := s.One(ctx, "SELECT balance FROM opd_wallet WHERE uid=?", []any{uid}, &b)
	if errors.Is(e, sql.ErrNoRows) {
		return 0, nil
	}
	return b, e
}

func (s Store) Wallet(ctx context.Context, uid int) (int64, []Entry, error) {
	b, e := s.Balance(ctx, uid)
	if e != nil {
		return 0, nil, e
	}
	q := "SELECT uid,ref,delta,details,created_ms,held FROM opd_ledger"
	var args []any
	if uid != 0 {
		q += " WHERE uid=?"
		args = append(args, uid)
	}
	r, e := s.Rows(ctx, q+" ORDER BY id DESC LIMIT 100", args...)
	if e != nil {
		return 0, nil, e
	}
	defer r.Close()
	items := []Entry{}
	for r.Next() {
		var v Entry
		if e = r.Scan(&v.UID, &v.Ref, &v.Delta, &v.Details, &v.Time, &v.Held); e != nil {
			return 0, nil, e
		}
		items = append(items, v)
	}
	return b, items, r.Err()
}

// All balance mutations are committed with the corresponding unique ledger reference.
func (s Store) post(ctx context.Context, uid int, ref, detail string, delta int64, held int) error {
	return s.postChecked(ctx, uid, ref, detail, delta, held, nil)
}

func (s Store) postChecked(ctx context.Context, uid int, ref, detail string, delta int64, held int, expected *int64) error {
	if uid <= 0 || delta == 0 || strings.TrimSpace(ref) == "" {
		return ErrConflict
	}
	q := "INSERT INTO opd_wallet(uid,balance) VALUES(?,0) ON CONFLICT(uid) DO NOTHING"
	if s.Dialect == conf.MySqlDB || s.Dialect == conf.MariaDB {
		q = "INSERT INTO opd_wallet(uid,balance) VALUES(?,0) ON DUPLICATE KEY UPDATE uid=VALUES(uid)"
	}
	if _, e := s.DB.ExecContext(ctx, s.bind(q), uid); e != nil {
		return e
	}
	if e := s.exec(ctx, "INSERT INTO opd_ledger(uid,ref,delta,details,created_ms,held) VALUES(?,?,?,?,?,?)", uid, ref, delta, detail, time.Now().UnixMilli(), held); e != nil {
		return e
	}
	if expected != nil {
		return s.exec(ctx, "UPDATE opd_wallet SET balance=balance+? WHERE uid=? AND balance=?", delta, uid, *expected)
	}
	e := s.exec(ctx, "UPDATE opd_wallet SET balance=balance+? WHERE uid=? AND balance>=?", delta, uid, -delta)
	if errors.Is(e, ErrConflict) {
		return ErrFunds
	}
	return e
}

var ErrBalanceChange = errors.New("积分须为非负整数，单次最多调整 1000 万积分")

// SetBalanceTx must run inside Store.Txn so the ledger and any profile edits roll back together.
func (s Store) SetBalanceTx(ctx context.Context, uid, actor int, request string, expected, target int64) error {
	if actor <= 0 || request == "" || len(request) > 60 || expected < 0 || target < 0 || target == expected ||
		target-expected > 10000000 || expected-target > 10000000 {
		return ErrBalanceChange
	}
	ref := fmt.Sprintf("admin/%d/%s", actor, request)
	detail := fmt.Sprintf("管理员 #%d · 用户详情调整积分", actor)
	return s.postChecked(ctx, uid, ref, detail, target-expected, 0, &expected)
}

func (s Store) Credit(ctx context.Context, uid int, ref, detail string, delta int64, hold bool) error {
	return s.Txn(ctx, func(t Store) error {
		h := 0
		if hold {
			h = 1
		}
		return t.post(ctx, uid, ref, detail, delta, h)
	})
}
func (s Store) Settle(ctx context.Context, ref, detail string, cost int64) error {
	return s.Txn(ctx, func(t Store) error {
		var uid int
		var delta int64
		if e := t.One(ctx, "SELECT uid,delta FROM opd_ledger WHERE ref=? AND held=1", []any{ref}, &uid, &delta); e != nil {
			return e
		}
		if cost < 0 || cost > -delta {
			return ErrConflict
		}
		if e := t.exec(ctx, "UPDATE opd_ledger SET held=0,delta=?,details=? WHERE ref=? AND held=1", -cost, detail, ref); e != nil {
			return e
		}
		if cost == -delta {
			return nil
		}
		return t.exec(ctx, "UPDATE opd_wallet SET balance=balance+? WHERE uid=?", -delta-cost, uid)
	})
}
func (s Store) RecoverHolds(ctx context.Context, uid int) error {
	r, e := s.Rows(ctx, "SELECT ref FROM opd_ledger WHERE held=1 AND uid=? AND created_ms<?", uid, time.Now().Add(-5*time.Minute).UnixMilli())
	if e != nil {
		return e
	}
	var refs []string
	for r.Next() {
		var ref string
		if e = r.Scan(&ref); e != nil {
			r.Close()
			return e
		}
		refs = append(refs, ref)
	}
	r.Close()
	for _, ref := range refs {
		if e = s.Settle(ctx, ref, "AI 请求超时，已解冻", 0); e != nil && !errors.Is(e, ErrConflict) && e != sql.ErrNoRows {
			return e
		}
	}
	return r.Err()
}

type Charge struct {
	Code, Plan, Trade   string
	Cents, Points, Time int64
	UID                 int
}

func (s Store) StartCharge(ctx context.Context, c Charge) error {
	return s.exec(ctx, "INSERT INTO opd_charge(code,uid,plan,cents,points,created_ms) VALUES(?,?,?,?,?,?)", c.Code, c.UID, c.Plan, c.Cents, c.Points, time.Now().UnixMilli())
}
func (s Store) FinishCharge(ctx context.Context, uid int, code, plan, trade string, cents int64) error {
	if strings.HasPrefix(plan, "speed:") || strings.HasPrefix(trade, "speed/") {
		return ErrConflict
	}
	return s.finishCharge(ctx, uid, code, plan, trade, cents, "afdian/", "爱发电")
}

func (s Store) finishCharge(ctx context.Context, uid int, code, plan, trade string, cents int64, prefix, provider string) error {
	return s.Txn(ctx, func(t Store) error {
		var c Charge
		if e := t.One(ctx, "SELECT uid,points,COALESCE(trade,'') FROM opd_charge WHERE code=? AND plan=? AND cents=?", []any{code, plan, cents}, &c.UID, &c.Points, &c.Trade); e != nil {
			return e
		}
		if trade == "" || (uid != 0 && c.UID != uid) {
			return ErrConflict
		}
		if c.Trade == trade {
			return nil
		}
		if e := t.exec(ctx, "UPDATE opd_charge SET trade=? WHERE code=? AND trade IS NULL", trade, code); e != nil {
			return e
		}
		if gb := TrafficGB(plan); gb > 0 {
			if c.Points != 0 || prefix != "" || cents <= 0 {
				return ErrConflict
			}
			return t.grantTraffic(ctx, c.UID, code, gb, 0, cents)
		}
		if e := t.post(ctx, c.UID, prefix+trade, fmt.Sprintf("%s充值 · ¥%d.%02d", provider, cents/100, cents%100), c.Points, 0); e != nil {
			return e
		}
		return t.receipt(ctx, c.UID, prefix+trade, fmt.Sprintf("充值 %d 积分", c.Points), fmt.Sprintf("¥%d.%02d", cents/100, cents%100))
	})
}
