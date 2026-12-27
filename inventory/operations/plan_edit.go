package operations

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"github.com/cloudreve/Cloudreve/v4/pkg/conf"
)

var ErrPlanChanged = errors.New("套餐已修改或下架，请重新打开套餐确认")

// Orders keep their original terms. Version zero also covers plans listed
// before editing was supported, including pages open during the upgrade.
func (s Store) EditPlan(ctx context.Context, id int64, p Plan, def int) error {
	if id < 1 || p.Revision < 0 || strings.TrimSpace(p.Title) == "" {
		return ErrConflict
	}
	return s.Txn(ctx, func(t Store) error {
		query := "SELECT gb,cents FROM disk_plans WHERE id=? AND active=1"
		switch t.Dialect {
		case conf.MySqlDB, conf.MariaDB, conf.PostgresDB:
			query += " FOR UPDATE"
		}
		var gb, cents int
		err := t.One(ctx, query, []any{id}, &gb, &cents)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrPlanChanged
		}
		if err != nil {
			return err
		}
		// Compare and advance the edit version before writing either table.
		if p.Revision == 0 {
			err = t.exec(ctx, "INSERT INTO opd_plan_versions(plan_id,revision) VALUES(?,1)", id)
		} else {
			err = t.exec(ctx, "UPDATE opd_plan_versions SET revision=revision+1 WHERE plan_id=? AND revision=?", id, p.Revision)
		}
		if errors.Is(err, ErrConflict) {
			return ErrPlanChanged
		}
		if err != nil {
			return err
		}
		// MySQL reports zero changed rows when only the other table changed.
		// The locked active row and the revision check above guard these updates.
		switch {
		case gb == 0:
			if err = t.validateGroupPlan(ctx, p, def); err != nil {
				return err
			}
			_, err = t.DB.ExecContext(ctx, t.bind("UPDATE opd_group_plans SET gid=?,monthly=?,yearly=? WHERE plan_id=?"), p.GroupID, p.Monthly, p.Yearly, id)
		case cents > 0:
			if p.MonthlyCents != 0 || p.YearlyCents != 0 || p.QuotaCents != 0 || p.Cents < 1 || p.Cents > 99999999 || p.GB < 1 || p.GB > 1048576 || p.Points != 0 || p.GroupID != 0 || p.Monthly != 0 || p.Yearly != 0 {
				return ErrConflict
			}
		default:
			if err = validateQuota(p); err != nil {
				return err
			}
			_, err = t.DB.ExecContext(ctx, t.bind("UPDATE opd_quota_plans SET points=? WHERE plan_id=?"), p.Points, id)
		}
		if err != nil {
			return err
		}
		if err = t.savePrices(ctx, id, p); err != nil {
			return err
		}
		_, err = t.DB.ExecContext(ctx, t.bind("UPDATE disk_plans SET title=?,gb=?,cents=?,instructions=? WHERE id=? AND active=1"), p.Title, p.GB, p.Cents, p.Instructions, id)
		return err
	})
}
