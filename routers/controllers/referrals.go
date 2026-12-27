package controllers

import (
	"github.com/cloudreve/Cloudreve/v4/application/dependency"
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/gin-gonic/gin"
)

func referralReady(c *gin.Context) bool {
	settings := dependency.FromContext(c).SettingProvider()
	return settings.RegisterEnabled(c) && settings.EmailActivationEnabled(c)
}

func ReferralDashboard(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	stats, err := opsStore(c).ReferralStats(c, inventory.UserFromContext(c).ID, referralReady(c))
	opsResult(c, stats, err)
}

func ReferralAdmin(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	store := opsStore(c)
	rules, err := store.ReferralRules(c)
	if err != nil {
		opsResult(c, nil, err)
		return
	}
	var paid, pending int
	var points int64
	err = store.One(c, `SELECT COUNT(CASE WHEN state='paid' THEN 1 END),COUNT(CASE WHEN state='pending' THEN 1 END),
 COALESCE(SUM(CASE WHEN state='paid' THEN inviter_points+welcome_points ELSE 0 END),0) FROM opd_referrals`, nil, &paid, &pending, &points)
	opsResult(c, gin.H{"rules": rules, "ready": referralReady(c), "paid": paid, "pending": pending, "points": points}, err)
}

func SaveReferralRules(c *gin.Context) {
	var rules operations.ReferralRules
	if !opsInput(c, &rules) {
		return
	}
	if !rules.Valid() {
		driveFail(c, "请检查奖励积分和每月奖励人数")
		return
	}
	if rules.Enabled && !referralReady(c) {
		driveFail(c, "请先开放注册并开启邮箱激活")
		return
	}
	opsResult(c, nil, opsStore(c).SaveReferralRules(c, rules))
}
