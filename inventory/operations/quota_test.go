package operations

import (
	"context"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestStackQuotaWithoutChangingMembership(t *testing.T) {
	ctx := context.Background()
	s := membershipFixture(t)
	now := time.Now().UnixMilli()
	require.NoError(t, s.Credit(ctx, 2, "seed", "seed", 200, false))
	require.NoError(t, s.Purchase(ctx, 2, 2, 1, Purchase{"month", "membership-first", 100, 0, 0}, now))
	before, e := s.Subscription(ctx, 2)
	require.NoError(t, e)
	require.NoError(t, s.Publish(ctx, Plan{Title: "Extra", GB: 10, Points: 45}, 2))
	buy := func(request string, price int64) error {
		return s.Purchase(ctx, 2, 2, 2, Purchase{"quota", request, price, 0, 0}, now)
	}
	require.Error(t, buy("quota-request-001", 1))
	require.Error(t, s.Order(ctx, 2, 2, 0))
	require.NoError(t, buy("quota-request-001", 45))
	require.Error(t, buy("quota-request-001", 45))
	require.NoError(t, buy("quota-request-002", 45))
	require.ErrorIs(t, buy("quota-request-003", 45), ErrFunds)
	extra, e := ExtraBytes(ctx, s.DB, 2)
	require.NoError(t, e)
	require.EqualValues(t, 20<<30, extra)
	require.NoError(t, s.ChangeOrder(ctx, 1, 2, "refunded", true))
	require.Error(t, s.ChangeOrder(ctx, 1, 2, "refunded", true))
	require.NoError(t, s.Retire(ctx, 2))
	require.Error(t, buy("quota-request-004", 45))
	after, e := s.Subscription(ctx, 2)
	require.NoError(t, e)
	require.Equal(t, before, after)
	b, e := s.Balance(ctx, 2)
	require.NoError(t, e)
	require.EqualValues(t, 55, b)
	require.NoError(t, s.ExpireDue(ctx, 2, before.Expires+1))
	extra, e = ExtraBytes(ctx, s.DB, 2)
	require.NoError(t, e)
	require.EqualValues(t, 10<<30, extra)
	_, e = s.DB.Group.UpdateOneID(2).SetMaxStorage(1 << 30).Save(ctx)
	require.NoError(t, e)
	_, e = s.DB.User.UpdateOneID(2).SetStorage(10 << 30).Save(ctx)
	require.NoError(t, e)
	require.NoError(t, s.QueueQuotaAlerts(ctx, now))
	seen := map[string]int{}
	collect := func(n Notice) error { seen[n.Kind]++; return nil }
	require.NoError(t, s.DeliverNotices(ctx, now+5000, collect))
	require.Equal(t, 3, seen["receipt"])
	require.Zero(t, seen["exceed_quota"])
	_, e = s.DB.User.UpdateOneID(2).SetStorage(12 << 30).Save(ctx)
	require.NoError(t, e)
	for _, at := range []int64{now + 6000, now + 12000} {
		require.NoError(t, s.QueueQuotaAlerts(ctx, at))
		require.NoError(t, s.DeliverNotices(ctx, at, collect))
	}
	require.Equal(t, 1, seen["exceed_quota"])
}
