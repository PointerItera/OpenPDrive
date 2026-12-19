package application

import (
	"context"
	"github.com/cloudreve/Cloudreve/v4/ent"
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/cloudreve/Cloudreve/v4/pkg/email"
	"time"
)

func (s *server) deliverNotices(ctx context.Context, store operations.Store) {
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	var nextScan time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-tick.C:
			cfg, err := s.dep.SettingClient().Gets(ctx, []string{"mail_receipt_enabled", "mail_exceed_quota_enabled", "mail_receipt_template", "mail_exceed_quota_template"})
			if err != nil {
				s.logger.Warning("Mail settings: %v", err)
				continue
			}
			if cfg["mail_exceed_quota_enabled"] == "1" && now.After(nextScan) {
				if e := store.QueueQuotaAlerts(ctx, now.UnixMilli()); e != nil {
					s.logger.Warning("Storage alerts: %v", e)
				}
				nextScan = now.Add(time.Minute)
			}
			err = store.DeliverNotices(ctx, now.UnixMilli(), func(n operations.Notice) error {
				key := "mail_" + n.Kind
				if cfg[key+"_enabled"] != "1" {
					return nil
				}
				u, e := s.dep.UserClient().GetByID(ctx, n.UID)
				if ent.IsNotFound(e) {
					return nil
				}
				if e != nil {
					return e
				}
				if u.Email == "" || u.Status != "active" {
					return nil
				}
				if n.Kind == "exceed_quota" {
					group, e := store.DB.Group.Get(ctx, u.GroupUsers)
					if e != nil {
						return e
					}
					extra, e := operations.ExtraBytes(ctx, store.DB, u.ID)
					if e != nil {
						return e
					}
					n.Used, n.Total = u.Storage, group.MaxStorage+extra
					if n.Used <= n.Total {
						return nil
					}
				}
				raw := cfg[key+"_template"]
				if raw == "" {
					raw = inventory.DefaultSettings[key+"_template"]
				}
				title, body, e := email.RenderNotice(ctx, s.dep.SettingProvider(), raw, u, n)
				if e != nil {
					return e
				}
				return s.dep.EmailClient(ctx).Send(ctx, u.Email, title, body)
			})
			if err != nil && ctx.Err() == nil {
				s.logger.Warning("Mail notification: %v", err)
			}
		}
	}
}
