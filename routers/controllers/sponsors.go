package controllers

import (
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/gin-gonic/gin"
	"strconv"
	"strings"
)

func SponsorList(admin bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		page, e := strconv.Atoi(c.DefaultQuery("page", "1"))
		if e != nil || page < 1 || page > 1000000 {
			driveFail(c, "页码无效")
			return
		}
		c.Header("Cache-Control", "private, no-store")
		s := opsStore(c)
		if admin {
			list, err := s.ManualSponsors(c, page)
			opsResult(c, list, err)
			return
		}
		board, err := s.Sponsors(c, inventory.UserFromContext(c).ID, page)
		opsResult(c, board, err)
	}
}
func SponsorVisibility(c *gin.Context) {
	var req struct {
		Named *bool `json:"named" binding:"required"`
	}
	if !opsInput(c, &req) {
		return
	}
	opsResult(c, nil, opsStore(c).SetSponsorName(c, inventory.UserFromContext(c).ID, *req.Named))
}
func SponsorAuto(c *gin.Context) {
	var req struct {
		Auto *bool `json:"auto" binding:"required"`
	}
	if !opsInput(c, &req) {
		return
	}
	opsResult(c, nil, opsStore(c).SetSponsorAuto(c, *req.Auto))
}
func SponsorUsers(c *gin.Context) {
	var req struct {
		Query string `json:"query" binding:"required,max=150"`
	}
	if !opsInput(c, &req) {
		return
	}
	c.Header("Cache-Control", "private, no-store")
	users, e := opsStore(c).SponsorSearch(c, strings.TrimSpace(req.Query))
	opsResult(c, users, e)
}
func SponsorCreate(c *gin.Context) {
	var req struct {
		UID   int    `json:"uid" binding:"min=1"`
		Cents int64  `json:"cents" binding:"min=1,max=999999999"`
		Ref   string `json:"ref" binding:"required,min=16,max=64"`
	}
	if !opsInput(c, &req) {
		return
	}
	opsResult(c, nil, opsStore(c).AddSponsor(c, inventory.UserFromContext(c).ID, req.UID, req.Cents, req.Ref))
}
func SponsorRevoke(c *gin.Context) {
	id, ok := opsID(c)
	if ok {
		opsResult(c, nil, opsStore(c).RevokeSponsor(c, inventory.UserFromContext(c).ID, id))
	}
}
