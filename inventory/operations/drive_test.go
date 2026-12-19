package operations

import (
	"context"
	"github.com/stretchr/testify/require"
	"sync"
	"testing"
	"time"
)

func TestChargeAndConcurrentSettlement(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	require.NoError(t, s.StartCharge(ctx, Charge{UID: 5, Code: "c1", Plan: "basic", Cents: 500, Points: 100}))
	require.Error(t, s.FinishCharge(ctx, 6, "c1", "basic", "paid", 500))
	require.Error(t, s.FinishCharge(ctx, 5, "c1", "basic", "paid", 50))
	require.NoError(t, s.FinishCharge(ctx, 0, "c1", "basic", "paid", 500))
	require.NoError(t, s.FinishCharge(ctx, 5, "c1", "basic", "paid", 500))
	require.NoError(t, s.StartCharge(ctx, Charge{UID: 6, Code: "c2", Plan: "basic", Cents: 500, Points: 100}))
	require.Error(t, s.FinishCharge(ctx, 6, "c2", "basic", "paid", 500))
	var wg sync.WaitGroup
	held := make(chan string, 2)
	for _, ref := range []string{"A", "B"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if s.Credit(ctx, 5, ref, "reserve", -70, true) == nil {
				held <- ref
			}
		}()
	}
	wg.Wait()
	close(held)
	require.Len(t, held, 1)
	ref := <-held
	require.NoError(t, s.Settle(ctx, ref, "done", 9))
	require.Error(t, s.Settle(ctx, ref, "duplicate", 0))
	b, l, e := s.Wallet(ctx, 5)
	require.NoError(t, e)
	require.EqualValues(t, 91, b)
	require.Len(t, l, 2)
	require.NoError(t, s.Credit(ctx, 5, "failed", "fail", -20, true))
	require.NoError(t, s.Settle(ctx, "failed", "refund", 0))
	b, _, e = s.Wallet(ctx, 5)
	require.NoError(t, e)
	require.EqualValues(t, 91, b)
}
func TestUnlockAndCollection(t *testing.T) {
	ctx := context.Background()
	s := testStore(t)
	r := Room{Code: "test", Mode: "read", Owner: 9, Member: 1, Remaining: 1, Price: 10, Expires: time.Now().Add(time.Hour).UnixMilli()}
	require.NoError(t, s.NewRoom(ctx, r))
	require.Error(t, s.Buy(ctx, r, 2))
	require.ErrorIs(t, s.Buy(ctx, r, 1), ErrFunds)
	require.False(t, s.Unlocked(ctx, r, 1))
	require.NoError(t, s.Credit(ctx, 1, "demo", "credit", 12, false))
	require.NoError(t, s.Buy(ctx, r, 1))
	require.Error(t, s.Buy(ctx, r, 1))
	require.True(t, s.Unlocked(ctx, r, 1))
	b, _, _ := s.Wallet(ctx, 1)
	require.EqualValues(t, 2, b)
	b, _, _ = s.Wallet(ctx, 9)
	require.EqualValues(t, 10, b)
	require.NoError(t, s.Slot(ctx, r.Code, false))
	require.Error(t, s.Slot(ctx, r.Code, false))
	require.Error(t, s.CloseRoom(ctx, r.Code, 1))
	require.NoError(t, s.CloseRoom(ctx, r.Code, 9))
	_, e := s.Room(ctx, r.Code)
	require.Error(t, e)
}
func TestPolicyInheritance(t *testing.T) {
	pool := []Weight{{1, 1}, {2, 3}}
	pins := []Location{{ID: 1, Policy: 2}, {ID: 2, Policy: 1}, {ID: 3, Policy: 55}}
	require.Equal(t, 1, choose(pool, pins, []int{3, 2, 1}, 3))
	require.Equal(t, 2, choose(pool, pins, []int{1}, 0))
	require.Equal(t, 1, choose(pool, nil, nil, 0))
	require.Equal(t, 2, choose(pool, nil, nil, 1))
}
