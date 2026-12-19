package controllers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/stretchr/testify/require"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestGatewayKeyOwnership(t *testing.T) {
	old := gateway{Base: "https://main.test/v1", Model: "m", Keys: []string{"main-secret"}, Rate: 1, Limit: 4, AI: true,
		Backups: []aiLine{{ID: "one", Base: "https://one.test", Model: "a", Keys: []string{"a-secret"}}, {ID: "two", Base: "https://two.test", Model: "b", Keys: []string{"b-secret"}}}}
	g := old
	g.Backups = []aiLine{old.Backups[1], old.Backups[0]}
	g.redact()
	public, _ := json.Marshal(g)
	require.NotContains(t, string(public), "secret")
	require.Equal(t, 1, g.Backups[0].KeyCount)
	require.NoError(t, g.prepareAI(old))
	require.Equal(t, []string{"b-secret"}, g.Backups[0].Keys)
	g.redact()
	g.Backups[0].Base = "https://new.test"
	require.Error(t, g.prepareAI(old))
	require.Empty(t, g.Backups[0].Keys)
	g.Backups[0].Keys = []string{"replacement"}
	g.Backups[1].ID = "two"
	require.Error(t, g.prepareAI(old))
	require.Error(t, (assistantStyle{Icon: "data:image/png;base64,AAAA"}).validate())
}

func TestGatewayFailover(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		var q struct{ Model string }
		if json.NewDecoder(r.Body).Decode(&q) != nil || r.URL.Path != "/"+q.Model+"/chat/completions" || r.Header.Get("Authorization") != "Bearer "+q.Model {
			t.Error("request reached wrong model or key")
		}
		switch q.Model {
		case "primary":
			http.Error(w, "busy", 429)
		case "disabled":
			t.Error("disabled provider used")
		case "missing":
			fmt.Fprint(w, `{"choices":[{"message":{"content":"no usage"}}]}`)
		case "bad":
			fmt.Fprint(w, `{"choices":[{"message":{"content":"invalid"}}],"usage":{"total_tokens":99999}}`)
		case "last":
			fmt.Fprint(w, `{"choices":[{"message":{"content":"ok"}}],"usage":{"total_tokens":1200}}`)
		}
	}))
	defer srv.Close()
	g := gateway{Base: srv.URL + "/primary", Model: "primary", Keys: []string{"primary"}, Rate: 2, Limit: 10}
	for _, id := range []string{"disabled", "missing", "bad", "last"} {
		g.Backups = append(g.Backups, aiLine{Disabled: id == "disabled", Model: id, Base: srv.URL + "/" + id, Keys: []string{id}})
	}
	res, err := g.complete(context.Background(), "q", func(s string) error {
		if s != "ok" {
			return errors.New("invalid")
		}
		return nil
	})
	require.NoError(t, err)
	require.Equal(t, aiResult{"ok", 3, 1200, "last"}, res)
	require.EqualValues(t, 4, calls.Load())
	g.Backups = nil
	_, err = g.complete(context.Background(), "q", nil)
	require.Error(t, err)
}
func TestGatewayTimeoutLeavesBackupBudget(t *testing.T) {
	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { time.Sleep(750 * time.Millisecond); w.WriteHeader(503) }))
	defer slow.Close()
	ok := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"choices":[{"message":{"content":"ok"}}],"usage":{"total_tokens":10}}`)
	}))
	defer ok.Close()
	g := gateway{Base: slow.URL, Keys: []string{"k"}, Backups: []aiLine{{Base: ok.URL, Model: "backup", Keys: []string{"k2"}}}, Rate: 1, Limit: 1}
	ctx, cancel := context.WithTimeout(context.Background(), 600*time.Millisecond)
	defer cancel()
	res, err := g.complete(ctx, "hi", nil)
	require.NoError(t, err)
	require.Equal(t, "backup", res.Model)
}
