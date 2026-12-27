package operations

import (
	"context"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestCheckoutSnapshot(t *testing.T) {
	s := membershipFixture(t)
	ctx := context.Background()
	require.NoError(t, s.EditPlan(ctx, 1, Plan{GroupID: 4, Title: "Both", Monthly: 100, MonthlyCents: 500, YearlyCents: 4000}, 2))
	order := Charge{UID: 2, Cents: 500, Code: "test-checkout", Plan: "speed:7:auto:shop"}
	input := Checkout{PlanID: 1, Request: "0000000000000001", Cycle: "month", Revision: 1}
	require.ErrorIs(t, s.Purchase(ctx, 2, 2, 1, Purchase{Request: input.Request, Cycle: "month", Price: 100, Revision: 1, Expected: -1}, time.Now().UnixMilli()), ErrConflict)
	wrong := order
	wrong.Cents = 499
	require.ErrorIs(t, s.StartCheckout(ctx, wrong, input, 2), ErrPeriod)
	wrong = order
	wrong.UID = 1
	require.Error(t, s.StartCheckout(ctx, wrong, input, 2))
	require.NoError(t, s.StartCheckout(ctx, order, input, 2))
	wrong = order
	wrong.Code = "retry"
	require.Error(t, s.StartCheckout(ctx, wrong, input, 2))
	require.Error(t, s.ChangeOrder(ctx, 1, 1, "paid", true))
	require.Error(t, s.FinishSpeed(ctx, order, "first"))
	require.NoError(t, s.EditPlan(ctx, 1, Plan{GroupID: 6, Title: "new", Revision: 1, Yearly: 90}, 2))
	require.ErrorIs(t, s.StartCheckout(ctx, wrong, input, 2), ErrPlanChanged)
	require.NoError(t, s.SettleCheckout(ctx, order, "first", 2))
	require.NoError(t, s.SettleCheckout(ctx, order, "first", 2))
	require.Error(t, s.SettleCheckout(ctx, order, "second", 2))
	m, e := s.Subscription(ctx, 2)
	require.NoError(t, e)
	require.Equal(t, 4, m.GroupID)
	require.InDelta(t, extend(time.Now().UnixMilli(), 1), m.Expires, 10000)
	p, e := s.List(ctx, "orders", Filter{Page: 1, Query: order.Code})
	require.NoError(t, e)
	require.Len(t, p.Items, 1)
	require.Equal(t, "Both", p.Items[0]["title"])
	a, e := s.Sponsors(ctx, 2, 1)
	require.NoError(t, e)
	require.EqualValues(t, 500, a.Total)
	require.NoError(t, s.ChangeOrder(ctx, 1, 1, "refunded", true))
	b, e := s.Balance(ctx, 2)
	require.NoError(t, e)
	require.Zero(t, b)
	a, e = s.Sponsors(ctx, 2, 1)
	require.NoError(t, e)
	require.Zero(t, a.Total)
}
func TestCheckoutQuotaAndReview(t *testing.T) {
	s := membershipFixture(t)
	ctx := context.Background()
	require.NoError(t, s.Publish(ctx, Plan{Title: "api", GB: 3, QuotaCents: 99}, 2))
	require.Error(t, s.Purchase(ctx, 2, 2, 2, Purchase{Request: "1234567890123456", Price: 1, Cycle: "quota"}, time.Now().UnixMilli()))
	c := Charge{UID: 2, Code: "one", Plan: "speed:7:wxpay:shop", Cents: 99}
	require.NoError(t, s.StartCheckout(ctx, c, Checkout{PlanID: 2, Cycle: "quota", Request: "0000000000000001"}, 2))
	require.NoError(t, s.Retire(ctx, 2))
	require.NoError(t, s.SettleCheckout(ctx, c, "test", 2))
	require.NoError(t, s.SettleCheckout(ctx, c, "test", 2))
	extra, e := ExtraBytes(ctx, s.DB, 2)
	require.NoError(t, e)
	require.EqualValues(t, 3<<30, extra)
	require.NoError(t, s.ChangeOrder(ctx, 1, 1, "refunded", true))
	extra, e = ExtraBytes(ctx, s.DB, 2)
	require.NoError(t, e)
	require.Zero(t, extra)
	require.NoError(t, s.Publish(ctx, Plan{Title: "annual", GroupID: 4, YearlyCents: 99}, 2))
	c.Code = "two"
	require.NoError(t, s.StartCheckout(ctx, c, Checkout{PlanID: 3, Cycle: "year", Request: "0000000000000002"}, 2))
	require.NoError(t, s.DB.User.UpdateOneID(2).SetGroupID(6).Exec(ctx))
	require.Error(t, s.SettleCheckout(ctx, c, "test", 2))
	require.NoError(t, s.SettleCheckout(ctx, c, "new", 2))
	st, e := s.CheckoutState(ctx, c.Code, 2)
	require.NoError(t, e)
	require.Equal(t, "review", st)
	u, e := s.DB.User.Get(ctx, 2)
	require.NoError(t, e)
	require.Equal(t, 6, u.GroupUsers)
	require.NoError(t, s.ChangeOrder(ctx, 1, 2, "refunded", true))
}

func TestCheckoutRenewalAfterPointsPurchase(t *testing.T) {
	s := membershipFixture(t)
	ctx := context.Background()
	require.NoError(t, s.EditPlan(ctx, 1, Plan{
		GroupID: 4, Title: "Monthly points, annual online", Monthly: 100, YearlyCents: 5000,
	}, 2))

	order := Charge{UID: 2, Code: "renewal", Cents: 5000, Plan: "speed:7:auto:shop"}
	in := Checkout{PlanID: 1, Request: "0000000000000001", Cycle: "year", Revision: 1}
	require.NoError(t, s.StartCheckout(ctx, order, in, 2))
	require.NoError(t, s.StartCharge(ctx, Charge{UID: 2, Code: "points", Plan: "afd", Cents: 100, Points: 100}))
	require.NoError(t, s.FinishCharge(ctx, 2, "points", "afd", "credit-1", 100))
	now := time.Now().UnixMilli()
	require.NoError(t, s.Purchase(ctx, 2, 2, 1, Purchase{
		Cycle: "month", Request: "monthly-00000001", Price: 100, Revision: 1,
	}, now))

	// An incoming payment for the same group extends the new expiry.
	require.NoError(t, s.SettleCheckout(ctx, order, "annual-1", 2))
	require.NoError(t, s.SettleCheckout(ctx, order, "annual-1", 2))
	m, err := s.Subscription(ctx, 2)
	require.NoError(t, err)
	require.Equal(t, extend(extend(now, 1), 12), m.Expires)
	require.ErrorIs(t, s.ChangeOrder(ctx, 1, 2, "refunded", true), ErrRefund)
	require.NoError(t, s.ChangeOrder(ctx, 1, 1, "refunded", true))
	m, err = s.Subscription(ctx, 2)
	require.NoError(t, err)
	require.Equal(t, extend(now, 1), m.Expires)
	balance, err := s.Balance(ctx, 2)
	require.NoError(t, err)
	require.Zero(t, balance)
	require.NoError(t, s.ChangeOrder(ctx, 1, 2, "refunded", true))
	balance, err = s.Balance(ctx, 2)
	require.NoError(t, err)
	require.EqualValues(t, 100, balance)
}
