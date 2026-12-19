package announcement

import (
	"context"
	"database/sql"
	"errors"
	"github.com/cloudreve/Cloudreve/v4/pkg/conf"
	_ "modernc.org/sqlite"
	"testing"
	"time"
)

func TestDelivery(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err = db.Exec("PRAGMA foreign_keys = ON"); err != nil {
		t.Fatal(err)
	}
	s, err := New(ctx, db, conf.SQLiteDB)
	if err != nil {
		t.Fatal(err)
	}
	initial, err := s.Watch(ctx, 1, "")
	if err != nil || initial.Unread != 0 {
		t.Fatal(initial, err)
	}

	// A publisher must not block behind the readers in a single-connection pool.
	wait := func(user int, version string) <-chan *Status {
		result := make(chan *Status, 1)
		go func() {
			st, err := s.Watch(ctx, user, version)
			if err != nil {
				t.Error(err)
			}
			result <- st
		}()
		return result
	}
	first, second := wait(1, initial.Version), wait(2, initial.Version)
	if err := s.Publish(ctx, 7, "更新", "**内容**"); err != nil {
		t.Fatal(err)
	}
	one, two := <-first, <-second
	if one == nil || two == nil || one.Unread != 1 || two.Unread != 1 {
		t.Fatal(one, two)
	}
	multiDevice := wait(1, one.Version)
	for i := 0; i < 2; i++ {
		if err := s.MarkRead(ctx, 1, one.Latest); err != nil {
			t.Fatal(err)
		}
	}
	if st := <-multiDevice; st == nil || st.Unread != 0 {
		t.Fatal(st)
	}
	reopened, err := New(ctx, db, conf.SQLiteDB)
	if err != nil {
		t.Fatal(err)
	}
	for _, user := range []int{1, 2, 3} {
		items, err := reopened.List(ctx, user, 1)
		if err != nil || len(items) != 1 || items[0].Read != (user == 1) || items[0].Body != "" {
			t.Fatal(items, err)
		}
	}
	a, err := s.Detail(ctx, one.Latest)
	if err != nil || a.Body != "**内容**" {
		t.Fatal(a, err)
	}
	removed := wait(2, two.Version)
	if err := s.Withdraw(ctx, one.Latest); err != nil {
		t.Fatal(err)
	}
	if st := <-removed; st == nil || st.Total != 0 || st.Unread != 0 {
		t.Fatal(st)
	}
	if _, err := s.Detail(ctx, one.Latest); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal(err)
	}
	if err := s.Publish(ctx, 7, "第二条", "test"); err != nil {
		t.Fatal(err)
	}
	latest, err := s.Watch(ctx, 1, initial.Version)
	if err != nil || latest.Latest <= one.Latest || latest.Unread != 1 {
		t.Fatal(latest, err)
	}
}
