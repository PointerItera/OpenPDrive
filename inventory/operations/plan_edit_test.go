package operations

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestEditMembershipDoesNotChangePastOrders(t *testing.T) {
	s := membershipFixture(t)
	ctx := context.Background()
	now := time.Now().UnixMilli()
	require.NoError(t, s.Credit(ctx, 2, "seed", "seed", 500, false))
	require.NoError(t, s.Purchase(ctx, 2, 2, 1, Purchase{Cycle: "month", Request: "membership-first", Price: 100}, now))
	before, err := s.Subscription(ctx, 2)
	require.NoError(t, err)
	updated := Plan{Title: "New", GroupID: 6, Monthly: 100, Instructions: "New terms"}
	require.Error(t, s.EditPlan(ctx, 1, Plan{Title: "Admin", GroupID: 1, Monthly: 100}, 2))
	require.Error(t, s.EditPlan(ctx, 1, Plan{Title: "Storage", GB: 10, Points: 100}, 2))
	require.NoError(t, s.EditPlan(ctx, 1, updated, 2))
	require.ErrorIs(t, s.EditPlan(ctx, 1, updated, 2), ErrPlanChanged)
	require.ErrorIs(t, s.Purchase(ctx, 2, 2, 1, Purchase{Cycle: "month", Request: "membership-stale", Price: 100, Expected: before.Expires}, now), ErrPlanChanged)
	after, err := s.Subscription(ctx, 2)
	require.NoError(t, err)
	require.Equal(t, before, after)
	var title string
	var group int
	require.NoError(t, s.One(ctx, "SELECT o.title,g.gid FROM disk_orders o JOIN opd_group_orders g ON g.order_id=o.id WHERE o.id=1", nil, &title, &group))
	require.Equal(t, "专业版", title)
	require.Equal(t, 4, group)
	updated.Revision = 1
	updated.GroupID = 4
	updated.Monthly = 150
	require.NoError(t, s.EditPlan(ctx, 1, updated, 2))
	plans, err := s.Plans(ctx)
	require.NoError(t, err)
	require.Len(t, plans, 1)
	require.EqualValues(t, 2, plans[0].Revision)
	require.EqualValues(t, 1, plans[0].ID)
	require.NoError(t, s.Purchase(ctx, 2, 2, 1, Purchase{Cycle: "month", Request: "membership-renew", Price: 150, Expected: before.Expires, Revision: 2}, now))
	balance, err := s.Balance(ctx, 2)
	require.NoError(t, err)
	require.EqualValues(t, 250, balance)
	require.NoError(t, s.Retire(ctx, 1))
	updated.Revision = 2
	require.ErrorIs(t, s.EditPlan(ctx, 1, updated, 2), ErrPlanChanged)
}

func TestEditQuotaAndLegacy(t *testing.T) {
	s := membershipFixture(t)
	ctx := context.Background()
	now := time.Now().UnixMilli()
	require.NoError(t, s.Credit(ctx, 2, "seed", "seed", 500, false))
	p := Plan{Title: "Storage", GB: 10, Points: 50}
	require.NoError(t, s.Publish(ctx, p, 2))
	buy := Purchase{Cycle: "quota", Request: "storage-purchase", Price: 50}
	require.NoError(t, s.Purchase(ctx, 2, 2, 2, buy, now))
	p.GB = 5
	require.NoError(t, s.EditPlan(ctx, 2, p, 2))
	buy.Request = "storage-purchase2"
	require.ErrorIs(t, s.Purchase(ctx, 2, 2, 2, buy, now), ErrPlanChanged)
	buy.Revision = 1
	require.NoError(t, s.Purchase(ctx, 2, 2, 2, buy, now))
	extra, err := ExtraBytes(ctx, s.DB, 2)
	require.NoError(t, err)
	require.EqualValues(t, 15<<30, extra)
	require.NoError(t, s.ChangeOrder(ctx, 1, 1, "refunded", true))
	extra, err = ExtraBytes(ctx, s.DB, 2)
	require.NoError(t, err)
	require.EqualValues(t, 5<<30, extra)
	legacy := Plan{Title: "Offline", GB: 10, Cents: 100}
	require.NoError(t, s.AddPlan(ctx, legacy))
	require.NoError(t, s.Order(ctx, 2, 3, 0))
	legacy.Cents = 220
	require.NoError(t, s.EditPlan(ctx, 3, legacy, 2))
	require.Error(t, s.Order(ctx, 4, 3, 0))
	require.NoError(t, s.Order(ctx, 4, 3, 1))
	var price int
	require.NoError(t, s.One(ctx, "SELECT cents FROM disk_orders WHERE buyer=2 AND plan_id=3", nil, &price))
	require.Equal(t, 100, price)
}
