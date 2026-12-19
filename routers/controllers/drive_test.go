package controllers

import (
	"net/url"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestAfdianCheckoutMatchesSettlement(t *testing.T) {
	const id = "a45353328af911eb973052540025c377"
	base := gateway{Creator: "test", Token: "example", Cents: 503, Points: 500}
	for _, v := range []struct{ plan, link string }{
		{" plan_id=" + id + " ", "https://ifdian.net/order/create?plan_id=" + id + "&product_type=0&remark=old"},
		{"", "https://afdian.net/order/create?product_type=0&plan_id=" + id},
		{id, ""},
		{id, "https://afdian.com/order/create?plan_id=" + id + "&product_type=0"},
	} {
		g := base
		g.Plan = v.plan
		g.Payment = v.link
		require.NoError(t, normalizePayment(&g))
		require.Equal(t, id, g.Plan)
		require.NotContains(t, g.Payment, "remark")
		link, err := g.checkout("OPD-test")
		require.NoError(t, err)
		u, err := url.Parse(link)
		require.NoError(t, err)
		require.Equal(t, "afdian.com", u.Host)
		require.Equal(t, url.Values{"plan_id": {id}, "product_type": {"0"}, "remark": {"OPD-test"}}, u.Query())
	}
	for _, link := range []string{"https://ifdian.net/order/create?plan_id=another", "https://afdian.com/order/create?plan_id=x&plan_id=y", "https://ifdian.net.example.org/order/create", "https://ifdian.net@afdian.com/order/create", "http://afdian.com/order/create", "https://ifdian.net/other"} {
		g := base
		g.Payment = link
		g.Plan = id
		require.Error(t, normalizePayment(&g))
	}
}

func TestAfdianOfficialExample(t *testing.T) {
	require.Equal(t, "a4acc28b81598b7e5d84ebdc3e91710c", afdSign("123", `{"a":333}`, 1624339905, "abc"))
}
func TestWorkspaceNames(t *testing.T) {
	for _, part := range []string{".", "..", "a/b", `a\b`, "", "a\x00b"} {
		require.False(t, safePart(part))
	}
	u, e := myPath("/资料/毕业班 1/作业#1.txt")
	require.NoError(t, e)
	require.Equal(t, "/资料/毕业班 1/作业#1.txt", u.Path())
}
