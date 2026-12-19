package operations

import (
	"context"
	"entgo.io/ent/dialect/sql"
	"github.com/cloudreve/Cloudreve/v4/ent"
	"github.com/cloudreve/Cloudreve/v4/pkg/conf"
	"github.com/stretchr/testify/require"
	_ "modernc.org/sqlite"
	"testing"
)

func testStore(t *testing.T) Store {
	driver, err := sql.Open("sqlite", ":memory:")
	require.NoError(t, err)
	driver.DB().SetMaxOpenConns(1)
	db := ent.NewClient(ent.Driver(driver))
	t.Cleanup(func() { db.Close() })
	s := Store{db, conf.SQLiteDB}
	require.NoError(t, s.Migrate(context.Background()))
	_, err = db.ExecContext(context.Background(), "CREATE TABLE users(id INTEGER PRIMARY KEY,nick TEXT)")
	require.NoError(t, err)
	return s
}

func TestOrderLifecycle(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	require.NoError(t, s.AddPlan(ctx, Plan{Title: "扩容", GB: 10, Cents: 1250, Instructions: "线下确认"}))
	require.NoError(t, s.Order(ctx, 23, 1, 0))
	require.ErrorIs(t, s.Order(ctx, 23, 1, 0), ErrConflict)
	require.ErrorIs(t, s.ChangeOrder(ctx, 19, 1, "cancelled", false), ErrConflict)
	require.ErrorIs(t, s.ChangeOrder(ctx, 23, 1, "paid", false), ErrConflict)
	require.NoError(t, s.Retire(ctx, 1))
	require.ErrorIs(t, s.Order(ctx, 22, 1, 0), ErrConflict)
	require.NoError(t, s.ChangeOrder(ctx, 1, 1, "paid", true))
	require.ErrorIs(t, s.ChangeOrder(ctx, 1, 1, "paid", true), ErrConflict)
	extra, err := ExtraBytes(ctx, s.DB, 23)
	require.NoError(t, err)
	require.Equal(t, int64(10<<30), extra)
	page, err := s.List(ctx, "orders", Filter{Page: 1, User: 22})
	require.NoError(t, err)
	require.Zero(t, page.Total)
	page, err = s.List(ctx, "orders", Filter{Page: 1, User: 23, Query: "扩容", State: "paid"})
	require.NoError(t, err)
	require.Equal(t, 1, page.Total)
	require.EqualValues(t, 1250, page.Items[0]["cents"])
	require.NoError(t, s.ChangeOrder(ctx, 1, 1, "refunded", true))
	extra, err = ExtraBytes(ctx, s.DB, 23)
	require.NoError(t, err)
	require.Zero(t, extra)
}

func TestReviewRollback(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	require.NoError(t, s.ReportShare(ctx, 2, 3, 4, "code", "文件", Report{"其他", "测试"}))
	require.ErrorIs(t, s.ReportShare(ctx, 2, 3, 4, "code", "文件", Report{"其他", "重复"}), ErrConflict)
	// No shares table in this fixture. A failed link removal must roll back review.
	require.Error(t, s.Review(ctx, 1, 1, "disabled", "停止分享"))
	page, err := s.List(ctx, "reports", Filter{Page: 1, State: "pending"})
	require.NoError(t, err)
	require.Equal(t, 1, page.Total)
	require.NoError(t, s.Review(ctx, 1, 1, "dismissed", "复核通过"))
	require.ErrorIs(t, s.Review(ctx, 1, 1, "resolved", "已解决"), ErrConflict)
}
