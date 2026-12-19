package operations

import (
	"context"
	"github.com/stretchr/testify/require"
	"sync"
	"sync/atomic"
	"testing"
)

func TestTrafficEntitlements(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	require.NoError(t, s.Put(ctx, PolicySlot, `{"Meter":true,"GB":2,"Points":50,"Cents":20}`))
	require.NoError(t, s.Credit(ctx, 2, "seed", "test", 200, false))
	nonce := "12345678901234567890123456789012"
	require.Error(t, s.BuyTraffic(ctx, 2, 2, 30, nonce))
	require.NoError(t, s.BuyTraffic(ctx, 2, 2, 50, nonce))
	require.Error(t, s.BuyTraffic(ctx, 2, 2, 50, nonce))
	c := Charge{Code: "SP00001", UID: 2, Cents: 20, Plan: "speed:1001:auto:traffic:2"}
	require.NoError(t, s.StartCharge(ctx, c))
	require.NoError(t, s.Put(ctx, PolicySlot, `{"Meter":true,"GB":4,"Points":80}`))
	require.NoError(t, s.FinishSpeed(ctx, c, "abc"))
	require.NoError(t, s.FinishSpeed(ctx, c, "abc"))
	b, e := s.Balance(ctx, 2)
	require.NoError(t, e)
	require.Equal(t, int64(150), b)
	a, e := s.Traffic(ctx, 2)
	require.NoError(t, e)
	require.Len(t, a.Orders, 2)
	require.Equal(t, int64(4<<30), a.Available)
	var count atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 12; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if s.ReserveTraffic(ctx, 2, 1<<30) == nil {
				count.Add(1)
			}
		}()
	}
	wg.Wait()
	require.Equal(t, int32(4), count.Load())
	require.NoError(t, s.ReleaseTraffic(ctx, 2, 100))
	require.Error(t, s.ReserveTraffic(ctx, 2, 101))
	require.NoError(t, s.ReserveTraffic(ctx, 2, 100))
}

func TestPublicationReview(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	for _, q := range []string{
		"CREATE TABLE files(id INTEGER PRIMARY KEY,file_children INTEGER,primary_entity INTEGER,owner_id INTEGER,name TEXT,size INTEGER,type INTEGER,is_symbolic INTEGER)",
		"CREATE TABLE shares(file_shares INTEGER,deleted_at DATETIME,expires DATETIME,remain_downloads INTEGER)",
		"CREATE TABLE direct_links(file_id INTEGER,deleted_at DATETIME)",
		"INSERT INTO files VALUES(2,1,NULL,9,'folder',0,1,0),(3,2,77,9,'readme.txt',10,0,0)",
		"INSERT INTO shares VALUES(2,NULL,NULL,NULL)",
	} {
		_, e := s.DB.ExecContext(ctx, q)
		require.NoError(t, e)
	}
	v, e := s.Published(ctx, 2)
	require.NoError(t, e)
	require.Equal(t, "pending", v.State)
	v.State = "approved"
	require.NoError(t, s.Decide(ctx, 5, v))
	require.True(t, s.Approved(ctx, 2, 9))
	require.False(t, s.Approved(ctx, 2, 10))
	require.Error(t, s.Decide(ctx, 5, v))
	v, e = s.Published(ctx, 2)
	require.NoError(t, e)
	require.NoError(t, s.exec(ctx, "UPDATE files SET primary_entity=78 WHERE id=3"))
	require.False(t, s.Approved(ctx, 2, 9))
	require.Error(t, s.Decide(ctx, 5, v))
	v, e = s.Published(ctx, 2)
	require.NoError(t, e)
	v.State = "approved"
	require.NoError(t, s.Decide(ctx, 5, v))
	require.NoError(t, s.exec(ctx, "INSERT INTO files VALUES(4,2,79,9,'more.txt',10,0,0)"))
	require.False(t, s.Approved(ctx, 2, 9))
	require.NoError(t, s.exec(ctx, "DELETE FROM shares"))
	_, e = s.Published(ctx, 2)
	require.Error(t, e)
}
