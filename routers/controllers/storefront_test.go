package controllers

import (
	"net/url"
	"testing"

	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/stretchr/testify/require"
)

func TestShopPrimaryPrice(t *testing.T) {
	config := speedConfig{Rate: 100, Minimum: 100, Channel: "auto"}
	require.Equal(t, "yuan", config.primaryPrice())
	for _, unit := range []string{"points", "yuan"} {
		next := config
		next.ShopPrimaryPrice = unit
		require.Empty(t, next.prepare(config))
		require.Equal(t, unit, next.primaryPrice())
		// Saving from an older admin page must preserve the preference.
		legacy := config
		require.Empty(t, legacy.prepare(next))
		require.Equal(t, unit, legacy.ShopPrimaryPrice)

		p := operations.Plan{Monthly: 199, MonthlyCents: 199}
		next.Enabled = true
		v, visible := next.storefront(p)
		require.True(t, visible)
		require.Equal(t, p.Monthly, v.Monthly)
		require.Equal(t, p.MonthlyCents, v.MonthlyCents)
	}
	invalid := config
	invalid.ShopPrimaryPrice = "invalid"
	require.NotEmpty(t, invalid.prepare(config))
}

func TestShopMethods(t *testing.T) {
	p := operations.Plan{Monthly: 50, MonthlyCents: 99}
	for _, m := range []string{"points", "api", "both", ""} {
		g := speedConfig{Enabled: true, ShopMode: m, Channel: "auto", Key: "test", PID: "12"}
		v, visible := g.storefront(p)
		require.True(t, visible)
		require.Equal(t, m != "api", v.Monthly > 0)
		require.Equal(t, m != "points", v.MonthlyCents > 0)
		g.Enabled = false
		_, visible = g.storefront(operations.Plan{QuotaCents: 33})
		require.False(t, visible)
		o := operations.Charge{Plan: "speed:12:auto:shop", Cents: 99, Code: "SP123"}
		q := url.Values{}
		for k, v := range g.form(o) {
			q.Set(k, v)
		}
		q.Set("trade_no", "test")
		q.Set("type", "wxpay")
		require.True(t, g.matches(o, q))
		q.Set("name", speedName(0))
		require.False(t, g.matches(o, q))
	}
}
