package operations

import (
	"context"
	"database/sql"
	entsql "entgo.io/ent/dialect/sql"
	"github.com/cloudreve/Cloudreve/v4/ent"
	_ "github.com/cloudreve/Cloudreve/v4/ent/runtime"
	"github.com/cloudreve/Cloudreve/v4/pkg/boolset"
	"github.com/cloudreve/Cloudreve/v4/pkg/conf"
	"github.com/stretchr/testify/require"
	"sync"
	"testing"
	"time"
)

func membershipFixture(t *testing.T) Store {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	_, err = db.Exec("PRAGMA foreign_keys=ON")
	require.NoError(t, err)
	s := Store{ent.NewClient(ent.Driver(entsql.OpenDB("sqlite3", db))), conf.SQLiteDB}
	t.Cleanup(func() { s.DB.Close() })
	ctx := context.Background()
	require.NoError(t, s.Migrate(ctx))
	require.NoError(t, s.DB.Schema.Create(ctx))
	for i, name := range []string{"admin", "user", "guest", "plus", "bad", "pro"} {
		g, e := s.DB.Group.Create().SetName(name).SetPermissions(&boolset.BooleanSet{[]byte{1, 4, 2, 4, 1, 4}[i]}).Save(ctx)
		require.NoError(t, e)
		require.Equal(t, i+1, g.ID)
	}
	for i, name := range []string{"owner", "buyer"} {
		_, e := s.DB.User.Create().SetNick(name).SetEmail(name + "@example.test").SetGroupID(i + 1).Save(ctx)
		require.NoError(t, e)
	}
	require.NoError(t, s.Publish(ctx, Plan{Title: "专业版", GroupID: 4, Monthly: 100, Yearly: 950}, 2))
	return s
}
func TestMembershipDefaultDatabase(t *testing.T) {
	s := membershipFixture(t)
	s.Dialect = ""
	ctx := context.Background()
	now := time.Now().UnixMilli()
	require.NoError(t, s.Credit(ctx, 2, "initial", "test", 100, false))
	require.NoError(t, s.Purchase(ctx, 2, 2, 1, Purchase{"month", "default-database", 100, 0, 0}, now))
	require.NoError(t, s.refundGroup(ctx, 1, 1, 2, now+1))
	balance, _, err := s.Wallet(ctx, 2)
	require.NoError(t, err)
	require.EqualValues(t, 100, balance)
}

func TestMembershipPaymentAndExpiry(t *testing.T) {
	s := membershipFixture(t)
	c := context.Background()
	now := time.Date(2028, 1, 31, 1, 0, 0, 0, time.UTC).UnixMilli()
	p := Purchase{"month", "monthly-00000001", 100, 0, 0}
	require.ErrorIs(t, s.Purchase(c, 2, 2, 1, p, now), ErrFunds)
	require.NoError(t, s.StartCharge(c, Charge{UID: 2, Code: "paid", Plan: "afd", Cents: 1100, Points: 1100}))
	require.NoError(t, s.FinishCharge(c, 2, "paid", "afd", "charge1", 1100))
	require.Error(t, s.Order(c, 2, 1, 0))
	require.Error(t, s.Purchase(c, 1, 2, 1, p, now))
	require.ErrorIs(t, s.Purchase(c, 2, 2, 1, Purchase{"year", p.Request, 100, 0, 0}, now), ErrPeriod)
	var wg sync.WaitGroup
	successes := make(chan int, 2)
	for i := range 2 {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			if s.Purchase(c, 2, 2, 1, p, now) == nil {
				successes <- i
			}
		}(i)
	}
	wg.Wait()
	require.Len(t, successes, 1)
	check := func(gid int, points, end int64) {
		u, e := s.DB.User.Get(c, 2)
		require.NoError(t, e)
		require.Equal(t, gid, u.GroupUsers)
		b, _, e := s.Wallet(c, 2)
		require.NoError(t, e)
		require.Equal(t, points, b)
		m, e := s.Subscription(c, 2)
		require.NoError(t, e)
		require.Equal(t, end, m.Expires)
	}
	feb := time.Date(2028, 2, 29, 1, 0, 0, 0, time.UTC).UnixMilli()
	check(4, 1000, feb)
	p.Expected = feb
	require.ErrorIs(t, s.Purchase(c, 2, 2, 1, p, now), ErrConflict)
	renew := Purchase{"year", "yearly-000000001", 950, feb, 0}
	require.NoError(t, s.Purchase(c, 2, 2, 1, renew, now+1))
	end := time.Date(2029, 2, 28, 1, 0, 0, 0, time.UTC).UnixMilli()
	check(4, 50, end)
	history, e := s.List(c, "orders", Filter{Page: 1, User: 2})
	require.NoError(t, e)
	require.Equal(t, 2, history.Total)
	require.Equal(t, "year", history.Items[0]["cycle"])
	require.EqualValues(t, 950, history.Items[0]["points"])
	require.ErrorIs(t, s.refundGroup(c, 1, 1, 2, now+2), ErrRefund)
	require.NoError(t, s.refundGroup(c, 1, 2, 2, now+2))
	require.Error(t, s.refundGroup(c, 1, 2, 2, now+3))
	check(4, 1000, feb)
	require.NoError(t, s.Retire(c, 1))
	require.Error(t, s.Purchase(c, 2, 2, 1, renew, now+4))
	require.NoError(t, s.ExpireDue(c, 2, feb))
	check(2, 1000, 0)
}
func TestMembershipEligibilityAndManualChange(t *testing.T) {
	s := membershipFixture(t)
	ctx := context.Background()
	for _, gid := range []int{1, 2, 3, 5, 99} {
		require.Error(t, s.Publish(ctx, Plan{GroupID: gid, Title: "test", Monthly: 100}, 2))
	}
	groups, e := s.SaleGroups(ctx, 2)
	require.NoError(t, e)
	require.Len(t, groups, 2)
	require.NoError(t, s.Credit(ctx, 2, "initial", "bonus", 200, false))
	p := Purchase{"month", "purchase-0000001", 100, 0, 0}
	now := time.Now().UnixMilli()
	require.NoError(t, s.Purchase(ctx, 2, 2, 1, p, now))
	require.NoError(t, s.ChangeOrder(ctx, 1, 1, "refunded", true))
	b, _, e := s.Wallet(ctx, 2)
	require.NoError(t, e)
	require.EqualValues(t, 200, b)
	p.Request = "purchase-0000002"
	require.NoError(t, s.Purchase(ctx, 2, 2, 1, p, now))
	require.NoError(t, s.DB.User.UpdateOneID(2).SetGroupID(6).Exec(ctx))
	require.NoError(t, s.ExpireDue(ctx, 2, extend(now, 2)))
	u, e := s.DB.User.Get(ctx, 2)
	require.NoError(t, e)
	require.Equal(t, 6, u.GroupUsers)
}
