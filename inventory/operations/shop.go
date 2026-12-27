package operations

import (
	"context"
	"crypto/sha256"
	"fmt"
	"strings"
	"time"
)

// The plan column snapshots the merchant and channel. The credit value and
// payment amount belong to the order even if the exchange rate changes.
func (s Store) SpeedOrder(ctx context.Context, code string, uid int) (Charge, error) {
	var c Charge
	err := s.One(ctx, "SELECT code,uid,plan,cents,points,COALESCE(trade,''),created_ms FROM opd_charge WHERE code=? AND plan LIKE 'speed:%'", []any{code}, &c.Code, &c.UID, &c.Plan, &c.Cents, &c.Points, &c.Trade, &c.Time)
	if err == nil && uid != 0 && uid != c.UID {
		return Charge{}, ErrConflict
	}
	return c, err
}

func (s Store) FinishSpeed(ctx context.Context, c Charge, trade string) error {
	if IsShop(c.Plan) || !strings.HasPrefix(c.Plan, "speed:") || trade == "" || len(trade) > 64 || c.UID <= 0 {
		return ErrConflict
	}
	return s.finishCharge(ctx, c.UID, c.Code, c.Plan, "speed/"+trade, c.Cents, "", "在线")
}

type TopUp struct {
	Product, State      string
	GB                  int64
	Code                string
	Cents, Points, Time int64
	Paid                bool
}

func (s Store) SpeedHistory(ctx context.Context, uid int) ([]TopUp, error) {
	rows, err := s.Rows(ctx, `SELECT c.code,c.cents,c.points,c.created_ms,c.plan,CASE WHEN c.trade IS NULL THEN 0 ELSE 1 END,COALESCE(r.title,''),COALESCE(r.state,'')
FROM opd_charge c LEFT JOIN opd_checkout x ON x.code=c.code LEFT JOIN disk_orders r ON r.id=x.order_id
WHERE c.uid=? AND c.plan LIKE 'speed:%' ORDER BY c.created_ms DESC LIMIT 20`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []TopUp{}
	for rows.Next() {
		var v TopUp
		var plan string
		if err = rows.Scan(&v.Code, &v.Cents, &v.Points, &v.Time, &plan, &v.Paid, &v.Product, &v.State); err != nil {
			return nil, err
		}
		v.GB = TrafficGB(plan)
		items = append(items, v)
	}
	return items, rows.Err()
}

func giftDigest(code string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(code))) }
func (s Store) IssueGift(ctx context.Context, issuer int, code string, points int64) error {
	if issuer <= 0 || len(code) != 32 || points < 1 || points > 10000000 {
		return ErrConflict
	}
	return s.exec(ctx, "INSERT INTO opd_gift(digest,issuer,points,created_ms) VALUES(?,?,?,?)", giftDigest(code), issuer, points, time.Now().UnixMilli())
}

func (s Store) RedeemGift(ctx context.Context, uid int, code string) (int64, error) {
	var points int64
	digest := giftDigest(code)
	err := s.Txn(ctx, func(t Store) error {
		if err := t.exec(ctx, "UPDATE opd_gift SET redeemed_by=?,used_ms=? WHERE digest=? AND redeemed_by=0", uid, time.Now().UnixMilli(), digest); err != nil {
			return err
		}
		if err := t.One(ctx, "SELECT points FROM opd_gift WHERE digest=?", []any{digest}, &points); err != nil {
			return err
		}
		return t.post(ctx, uid, "gift/"+digest, "兑换码充值", points, 0)
	})
	if err != nil {
		return 0, err
	}
	return points, nil
}
