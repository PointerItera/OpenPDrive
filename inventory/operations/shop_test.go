package operations

import (
	"context"
	"github.com/stretchr/testify/require"
	"strings"
	"sync"
	"testing"
)

func TestSpeedSettlementAndGift(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	order := Charge{Code: "order-a", UID: 7, Plan: "speed:2001:auto", Cents: 600, Points: 300}
	require.NoError(t, s.StartCharge(ctx, order))
	_, err := s.SpeedOrder(ctx, order.Code, 8)
	require.Error(t, err)
	require.Error(t, s.FinishCharge(ctx, 7, order.Code, order.Plan, "2000", 600))
	wrong := order
	wrong.Cents++
	require.Error(t, s.FinishSpeed(ctx, wrong, "2000"))
	gift := strings.Repeat("a", 32)
	require.NoError(t, s.IssueGift(ctx, 1, gift, 123))
	var wg sync.WaitGroup
	wins := make(chan int64, 6)
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = s.FinishSpeed(ctx, order, "2000")
			if v, e := s.RedeemGift(ctx, 7, gift); e == nil {
				wins <- v
			}
		}()
	}
	wg.Wait()
	require.Len(t, wins, 1)
	require.NoError(t, s.FinishSpeed(ctx, order, "2000"))
	require.Error(t, s.FinishSpeed(ctx, order, "2001"))
	order.Code = "order-b"
	require.NoError(t, s.StartCharge(ctx, order))
	require.Error(t, s.FinishSpeed(ctx, order, "2000"))
	history, err := s.SpeedHistory(ctx, 7)
	require.NoError(t, err)
	require.Len(t, history, 2)
	require.NotEqual(t, history[0].Paid, history[1].Paid)
	b, l, e := s.Wallet(ctx, 7)
	require.NoError(t, e)
	require.Len(t, l, 2)
	require.EqualValues(t, 423, b)
}
