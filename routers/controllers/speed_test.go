package controllers

import (
	"context"
	"crypto/md5"
	"fmt"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

type mockSpeed func(*http.Request) (*http.Response, error)

func (m mockSpeed) RoundTrip(r *http.Request) (*http.Response, error) { return m(r) }

func TestSpeedV1(t *testing.T) {
	g := speedConfig{Enabled: true, PID: "2001", Key: "fixture", Site: "https://drive.example.test", Rate: 100, Minimum: 100, Channel: "auto"}
	require.Empty(t, g.prepare(speedConfig{}))
	other := g
	other.PID = "2002"
	other.Key = ""
	require.NotEmpty(t, other.prepare(g))
	other.PID = g.PID
	require.Empty(t, other.prepare(g))
	require.Equal(t, g.Key, other.Key)
	o := operations.Charge{Code: "SP" + strings.Repeat("3", 30), UID: 7, Plan: "speed:2001:auto", Points: 123, Cents: 123}
	form := g.form(o)
	require.NotContains(t, form, "type")
	require.NotContains(t, form, "key")
	require.Equal(t, fmt.Sprintf("%x", md5.Sum([]byte("money=1.23&name=云盘充值 123 积分&notify_url=https://drive.example.test/api/v4/drive/speed/notify&out_trade_no="+o.Code+"&pid=2001&return_url=https://drive.example.test/api/v4/drive/speed/returnfixture"))), form["sign"])
	q := url.Values{"out_trade_no": {o.Code}, "type": {"wxpay"}, "trade_no": {"1001001"}, "name": {form["name"]}, "money": {"1.23"}, "pid": {"2001"}, "trade_status": {"TRADE_SUCCESS"}, "sign_type": {"MD5"}, "param": {""}}
	q.Set("sign", speedSign(q, g.Key))
	require.True(t, g.authentic(q) && g.matches(o, q))
	for k, v := range map[string]string{"pid": "3000", "money": "1.24", "name": "bad", "out_trade_no": "other", "type": "unknown", "trade_status": "failed", "sign_type": "SHA"} {
		prev := q.Get(k)
		q.Set(k, v)
		require.False(t, g.authentic(q))
		q.Set("sign", speedSign(q, g.Key))
		require.False(t, g.authentic(q) && g.matches(o, q))
		q.Set(k, prev)
		q.Set("sign", speedSign(q, g.Key))
	}
	q.Add("money", "1.23")
	require.False(t, g.authentic(q))
	for _, state := range []string{"1", "0"} {
		client := &http.Client{Transport: mockSpeed(func(r *http.Request) (*http.Response, error) {
			require.Equal(t, "dash.speedonline.cc", r.URL.Host)
			require.Equal(t, "order", r.URL.Query().Get("act"))
			require.Equal(t, o.Code, r.URL.Query().Get("out_trade_no"))
			body := "{\"code\":1,\"status\":" + state + ",\"pid\":2001,\"out_trade_no\":\"" + o.Code + "\",\"trade_no\":\"1001001\",\"name\":\"云盘充值 123 积分\",\"money\":\"1.23\",\"type\":\"wxpay\"}"
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
		})}
		result := g.query(context.Background(), o, client)
		if state == "1" {
			require.Equal(t, "1001001", result)
		} else {
			require.Empty(t, result)
		}
	}
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest("GET", "/return?"+q.Encode(), nil)
	SpeedReturn(c)
	require.Equal(t, "/wallet?payment="+o.Code, rec.Header().Get("Location"))
}
