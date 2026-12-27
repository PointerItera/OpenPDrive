package operations

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestCheckInRulesAndRollover(t *testing.T) {
	ctx := context.Background()
	s := testStore(t)
	// 23:59:59.999 on New Year's Eve in Beijing, independent of the host zone.
	now := time.Date(2026, 12, 31, 15, 59, 59, 999000000, time.UTC)
	before, err := s.CheckIn(ctx, 1, now, false)
	require.NoError(t, err)
	require.Equal(t, CheckInRules{true, 1, 5}, before.Rules)
	require.EqualValues(t, 1, before.ResetInMS)
	require.Zero(t, before.Points)
	_, err = s.CheckIn(ctx, 0, now, true)
	require.ErrorIs(t, err, ErrConflict)
	for _, bad := range []CheckInRules{{true, 0, 1}, {false, -1, 4}, {true, 8, 7}, {true, 3, 100001}} {
		require.ErrorIs(t, s.SaveCheckInRules(ctx, bad), ErrCheckInRules)
	}
	require.NoError(t, s.SaveCheckInRules(ctx, CheckInRules{false, 9, 9}))
	off, err := s.CheckIn(ctx, 1, now, true)
	require.NoError(t, err)
	require.False(t, off.Rules.Enabled)
	require.False(t, off.Awarded)
	balance, entries, err := s.Wallet(ctx, 1)
	require.NoError(t, err)
	require.Empty(t, entries)
	require.Zero(t, balance)

	require.NoError(t, s.SaveCheckInRules(ctx, CheckInRules{true, 9, 9}))
	for _, uid := range []int{1, 2} {
		claim, err := s.CheckIn(ctx, uid, now, true)
		require.NoError(t, err)
		require.True(t, claim.Awarded)
		require.EqualValues(t, 9, claim.Points)
	}
	require.NoError(t, s.SaveCheckInRules(ctx, CheckInRules{true, 3, 3}))
	for _, claim := range []bool{false, true} {
		replay, err := s.CheckIn(ctx, 1, now, claim)
		require.NoError(t, err)
		require.False(t, replay.Awarded)
		require.EqualValues(t, 9, replay.Points)
	}
	next, err := s.CheckIn(ctx, 1, now.Add(time.Millisecond), true)
	require.NoError(t, err)
	require.True(t, next.Awarded)
	require.EqualValues(t, 3, next.Points)
	require.EqualValues(t, (24 * time.Hour).Milliseconds(), next.ResetInMS)
	balance, entries, err = s.Wallet(ctx, 1)
	require.NoError(t, err)
	require.EqualValues(t, 12, balance)
	require.Len(t, entries, 2)
	require.Equal(t, "checkin/1/2027-01-01", entries[0].Ref)
	require.Equal(t, "checkin/1/2026-12-31", entries[1].Ref)
}

func TestCheckInConcurrent(t *testing.T) {
	ctx := context.Background()
	s := testStore(t)
	now := time.Now()
	const n = 32
	var results [n]CheckInStatus
	var errs [n]error
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() {
			results[i], errs[i] = s.CheckIn(ctx, 42, now, true)
		})
	}
	wg.Wait()
	count := 0
	for i, result := range results {
		require.NoError(t, errs[i])
		require.Equal(t, results[0].Points, result.Points)
		if result.Awarded {
			count++
		}
	}
	require.Equal(t, 1, count)
	balance, entries, err := s.Wallet(ctx, 42)
	require.NoError(t, err)
	require.Len(t, entries, 1)
	require.Equal(t, results[0].Points, balance)
	require.GreaterOrEqual(t, balance, int64(1))
	require.LessOrEqual(t, balance, int64(5))
	require.Equal(t, "每日签到", entries[0].Details)
	require.Zero(t, entries[0].Held)
}
