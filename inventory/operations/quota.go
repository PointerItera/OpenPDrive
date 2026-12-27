package operations

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
)

var ErrQuota = errors.New("扩容包需填写 1 至 1048576 GB 容量及有效的积分或在线价格，不可绑定用户组")

func validateQuota(p Plan) error {
	if p.GroupID != 0 || p.Monthly != 0 || p.Yearly != 0 || p.Cents != 0 || p.GB < 1 || p.GB > 1048576 || !p.validQuotaPrices() || strings.TrimSpace(p.Title) == "" {
		return ErrQuota
	}
	return nil
}

func (s Store) publishQuota(ctx context.Context, p Plan) error {
	if err := validateQuota(p); err != nil {
		return err
	}
	return s.Txn(ctx, func(t Store) error {
		id, e := t.insertID(ctx, "INSERT INTO disk_plans(title,gb,cents,instructions,active,created_ms) VALUES(?,?,0,?,1,?)", p.Title, p.GB, p.Instructions, time.Now().UnixMilli())
		if e != nil {
			return e
		}
		if err := t.savePrices(ctx, id, p); err != nil {
			return err
		}
		return t.exec(ctx, "INSERT INTO opd_quota_plans(plan_id,points) VALUES(?,?)", id, p.Points)
	})
}
func (s Store) buyQuota(ctx context.Context, uid int, id int64, p Purchase, now int64) error {
	return s.Txn(ctx, func(t Store) error {
		gid, e := t.lockBuyer(ctx, uid)
		if e != nil {
			return e
		}
		var title, desc string
		var gb, price int64
		if e = t.One(ctx, "SELECT d.title,d.instructions,d.gb,q.points FROM disk_plans d JOIN opd_quota_plans q ON q.plan_id=d.id LEFT JOIN opd_plan_versions v ON v.plan_id=d.id WHERE d.id=? AND d.active=1 AND COALESCE(v.revision,0)=?", []any{id, p.Revision}, &title, &desc, &gb, &price); e != nil || price != p.Price || gb < 1 || gb > 1048576 {
			return ErrPlanChanged
		}
		group, e := t.DB.Group.Get(ctx, gid)
		if e != nil {
			return e
		}
		extra, e := ExtraBytes(ctx, t.DB, uid)
		if e != nil {
			return e
		}
		if group.MaxStorage < 0 || math.MaxInt64-group.MaxStorage-extra < gb<<30 {
			return ErrConflict
		}
		if e = t.post(ctx, uid, fmt.Sprintf("quota/%d/%s", uid, p.Request), "存储配额 · "+title, -price, 0); e != nil {
			return e
		}
		oid, e := t.insertID(ctx, "INSERT INTO disk_orders(buyer,plan_id,title,gb,cents,instructions,state,created_ms,changed_ms) VALUES(?,?,?,?,0,?,'paid',?,?)", uid, id, title, gb, desc, now, now)
		if e != nil {
			return e
		}
		if e = t.exec(ctx, "INSERT INTO opd_quota_orders(order_id,points) VALUES(?,?)", oid, price); e != nil {
			return e
		}
		return t.receipt(ctx, uid, fmt.Sprint(oid), fmt.Sprintf("%s · +%d GB", title, gb), fmt.Sprintf("%d 积分", price))
	})
}
func (s Store) refundQuota(ctx context.Context, actor int, id int64) error {
	return s.Txn(ctx, func(t Store) error {
		var uid int
		var points int64
		if e := t.One(ctx, "SELECT o.buyer,q.points FROM disk_orders o JOIN opd_quota_orders q ON q.order_id=o.id WHERE o.id=? AND o.state='paid'", []any{id}, &uid, &points); e != nil {
			return ErrConflict
		}
		if e := t.exec(ctx, "UPDATE disk_orders SET state='refunded',operator_id=?,changed_ms=? WHERE id=? AND state='paid'", actor, time.Now().UnixMilli(), id); e != nil {
			return e
		}
		if points == 0 {
			return nil
		}
		return t.post(ctx, uid, fmt.Sprintf("quota-refund/%d", id), fmt.Sprintf("存储配额退款 #%d", id), points, 0)
	})
}
