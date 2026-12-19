package operations

import (
	"context"
	"errors"
	"fmt"
	"github.com/cloudreve/Cloudreve/v4/pkg/conf"
	"time"
)

// Queue the receipt in the same transaction as the purchase.
func (s Store) receipt(ctx context.Context, uid int, order, product, amount string) error {
	return s.exec(ctx, "INSERT INTO opd_mail_outbox(ref,uid,kind,product,amount,due) VALUES(?,?,'receipt',?,?,?)", order, uid, product, amount, time.Now().UnixMilli())
}

type Notice struct {
	Ref, Kind, Product, Amount string
	UID, Attempts              int
	Used, Total                int64
}

// Recheck overdue accounts after group changes, refunds or expiration.
// A full day must pass before another alert is eligible.
func (s Store) QueueQuotaAlerts(ctx context.Context, now int64) error {
	groups := "\"groups\""
	if s.Dialect == conf.MySqlDB || s.Dialect == conf.MariaDB {
		groups = "`groups`"
	}
	q := "SELECT u.id FROM users u JOIN " + groups + " g ON g.id=u.group_users LEFT JOIN opd_quota_alerts a ON a.uid=u.id WHERE u.deleted_at IS NULL AND u.status='active' AND (a.uid IS NULL OR a.sent_ms<=?) AND u.storage>g.max_storage AND u.storage-g.max_storage > (SELECT COALESCE(SUM(o.gb),0) FROM disk_orders o WHERE o.buyer=u.id AND o.state='paid')*1073741824 ORDER BY u.id LIMIT 100"
	rows, e := s.Rows(ctx, q, now-86400000)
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
		e = s.Txn(ctx, func(t Store) error {
			if _, err := t.DB.ExecContext(ctx, t.bind("DELETE FROM opd_quota_alerts WHERE uid=? AND sent_ms<=?"), id, now-86400000); err != nil {
				return err
			}
			if err := t.exec(ctx, "INSERT INTO opd_quota_alerts(uid,sent_ms) VALUES(?,?)", id, now); err != nil {
				return err
			}
			return t.exec(ctx, "INSERT INTO opd_mail_outbox(ref,uid,kind,product,amount,due) VALUES(?,?,'exceed_quota','','',?)", fmt.Sprintf("quota/%d", id), id, now)
		})
		if e != nil && !errors.Is(e, ErrConflict) {
			return e
		}
	}
	return nil
}

func (s Store) DeliverNotices(ctx context.Context, now int64, send func(Notice) error) error {
	rows, e := s.Rows(ctx, "SELECT ref,uid,kind,product,amount,attempts FROM opd_mail_outbox WHERE due<=? ORDER BY due LIMIT 100", now)
	if e != nil {
		return e
	}
	var batch []Notice
	for rows.Next() {
		var n Notice
		if e = rows.Scan(&n.Ref, &n.UID, &n.Kind, &n.Product, &n.Amount, &n.Attempts); e != nil {
			rows.Close()
			return e
		}
		batch = append(batch, n)
	}
	rows.Close()
	if e = rows.Err(); e != nil {
		return e
	}
	var last error
	for _, n := range batch {
		if e = s.exec(ctx, "UPDATE opd_mail_outbox SET attempts=attempts+1,due=? WHERE ref=? AND due<=? AND attempts=?", now+60000, n.Ref, now, n.Attempts); errors.Is(e, ErrConflict) {
			continue
		} else if e != nil {
			return e
		}
		if err := send(n); err != nil {
			last = err
			if n.Attempts < 4 {
				continue
			}
		}
		if e = s.exec(ctx, "DELETE FROM opd_mail_outbox WHERE ref=? AND attempts=?", n.Ref, n.Attempts+1); e != nil {
			return e
		}
	}
	return last
}
