package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/cloudreve/Cloudreve/v4/pkg/conf"
)

const PolicySlot = "sharing.v1"

type LinkPolicy struct {
	Review, Meter     bool
	GB, Points, Cents int64
}

func (p LinkPolicy) Valid() bool {
	return p.GB >= 1 && p.GB <= 10240 && p.Points >= 0 && p.Points <= 10000000 && p.Cents >= 0 && p.Cents <= 1000000 && (!p.Meter || p.Cents+p.Points > 0)
}

func (s Store) LinkPolicy(ctx context.Context) (LinkPolicy, error) {
	p := LinkPolicy{GB: 10}
	raw, err := s.Lookup(ctx, PolicySlot)
	if err == nil && raw != "" {
		err = json.Unmarshal([]byte(raw), &p)
		if err == nil && !p.Valid() {
			err = ErrConflict
		}
	}
	return p, err
}

// Payment terms are immutable, even when the administrator changes the pack.
func TrafficGB(plan string) int64 {
	parts := strings.Split(plan, ":")
	if len(parts) != 5 || parts[0] != "speed" || parts[3] != "traffic" {
		return 0
	}
	gb, e := strconv.ParseInt(parts[4], 10, 64)
	if e != nil || gb < 1 || gb > 10240 {
		return 0
	}
	return gb
}

type TrafficPurchase struct {
	Ref                     string
	GB, Points, Cents, Time int64
}
type TrafficAccount struct {
	Available, Purchased int64
	Orders               []TrafficPurchase
}

func (s Store) Traffic(ctx context.Context, uid int) (TrafficAccount, error) {
	a := TrafficAccount{Orders: []TrafficPurchase{}}
	err := s.One(ctx, "SELECT available,purchased FROM opd_traffic WHERE uid=?", []any{uid}, &a.Available, &a.Purchased)
	if errors.Is(err, sql.ErrNoRows) {
		return a, nil
	}
	if err != nil {
		return a, err
	}
	r, err := s.Rows(ctx, "SELECT ref,gb,points,cents,created_ms FROM opd_traffic_orders WHERE uid=? ORDER BY created_ms DESC LIMIT 30", uid)
	if err != nil {
		return a, err
	}
	defer r.Close()
	for r.Next() {
		var o TrafficPurchase
		if err = r.Scan(&o.Ref, &o.GB, &o.Points, &o.Cents, &o.Time); err != nil {
			return a, err
		}
		a.Orders = append(a.Orders, o)
	}
	return a, r.Err()
}

func (s Store) BuyTraffic(ctx context.Context, uid int, gb, points int64, request string) error {
	if uid <= 0 || len(request) != 32 || points <= 0 {
		return ErrConflict
	}
	return s.Txn(ctx, func(t Store) error {
		p, e := t.LinkPolicy(ctx)
		if e != nil {
			return e
		}
		if !p.Meter || gb != p.GB || points != p.Points {
			return ErrPlanChanged
		}
		ref := fmt.Sprintf("traffic/%d/%s", uid, request)
		if e = t.post(ctx, uid, ref, fmt.Sprintf("直链流量包 · %d GiB", gb), -points, 0); e != nil {
			return e
		}
		return t.grantTraffic(ctx, uid, ref, gb, points, 0)
	})
}

func (s Store) grantTraffic(ctx context.Context, uid int, ref string, gb, points, cents int64) error {
	if e := s.exec(ctx, "INSERT INTO opd_traffic_orders(ref,uid,gb,points,cents,created_ms) VALUES(?,?,?,?,?,?)", ref, uid, gb, points, cents, time.Now().UnixMilli()); e != nil {
		return e
	}
	q := "INSERT INTO opd_traffic(uid,available,purchased) VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET available=opd_traffic.available+excluded.available,purchased=opd_traffic.purchased+excluded.purchased"
	if s.Dialect == conf.MySqlDB || s.Dialect == conf.MariaDB {
		q = "INSERT INTO opd_traffic(uid,available,purchased) VALUES(?,?,?) ON DUPLICATE KEY UPDATE available=available+VALUES(available),purchased=purchased+VALUES(purchased)"
	}
	if e := s.exec(ctx, q, uid, gb<<30, gb<<30); e != nil {
		return e
	}
	amount := fmt.Sprintf("%d 积分", points)
	if cents > 0 {
		amount = fmt.Sprintf("¥%d.%02d", cents/100, cents%100)
	}
	return s.receipt(ctx, uid, ref, fmt.Sprintf("直链流量包 %d GiB", gb), amount)
}

// Only the database decides whether concurrent downloads can reserve bytes.
func (s Store) ReserveTraffic(ctx context.Context, uid int, n int64) error {
	if n <= 0 || uid <= 0 {
		return ErrConflict
	}
	return s.exec(ctx, "UPDATE opd_traffic SET available=available-? WHERE uid=? AND available>=?", n, uid, n)
}
func (s Store) ReleaseTraffic(ctx context.Context, uid int, n int64) error {
	if n <= 0 || uid <= 0 {
		return ErrConflict
	}
	return s.exec(ctx, "UPDATE opd_traffic SET available=available+? WHERE uid=? AND purchased-available>=?", n, uid, n)
}
