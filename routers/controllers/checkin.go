package controllers

import (
	"errors"
	"net/http"
	"time"

	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/gin-gonic/gin"
)

func DailyCheckIn(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	status, err := opsStore(c).CheckIn(c, inventory.UserFromContext(c).ID, time.Now(), c.Request.Method == http.MethodPost)
	opsResult(c, status, err)
}

func CheckInAdmin(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	store := opsStore(c)
	if c.Request.Method == http.MethodGet {
		rules, err := store.CheckInRules(c)
		opsResult(c, rules, err)
		return
	}
	var rules operations.CheckInRules
	if !opsInput(c, &rules) {
		return
	}
	err := store.SaveCheckInRules(c, rules)
	if errors.Is(err, operations.ErrCheckInRules) {
		driveFail(c, err.Error())
		return
	}
	opsResult(c, rules, err)
}
