package controllers

import (
	"encoding/json"
	"github.com/cloudreve/Cloudreve/v4/application/dependency"
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/cloudreve/Cloudreve/v4/pkg/filemanager/manager"
	"github.com/cloudreve/Cloudreve/v4/service/explorer"
	"github.com/gin-gonic/gin"
	"net/http"
	"strconv"
	"strings"
)

func SharingAdmin(c *gin.Context) {
	s := opsStore(c)
	c.Header("Cache-Control", "no-store")
	if c.Request.Method == "GET" {
		p, e := s.LinkPolicy(c)
		opsResult(c, p, e)
		return
	}
	var p operations.LinkPolicy
	if !opsInput(c, &p) {
		return
	}
	if !p.Valid() {
		driveFail(c, "流量包须为 1 至 10240 GiB，启用计费需设置至少一种价格。积分上限 1000 万，人民币上限 100 万分。")
		return
	}
	if p.Meter && p.Cents > 0 && p.Points == 0 {
		g, e := speedSettings(c)
		if e != nil || !g.Enabled {
			driveFail(c, "仅支持人民币购买时，请先开启在线支付")
			return
		}
	}
	raw, e := json.Marshal(p)
	if e == nil {
		e = s.Put(c, operations.PolicySlot, string(raw))
	}
	opsResult(c, p, e)
}
func UserTraffic(c *gin.Context) {
	s := opsStore(c)
	uid := inventory.UserFromContext(c).ID
	c.Header("Cache-Control", "no-store")
	if c.Request.Method == "POST" {
		var in struct {
			GB, Points int64
			Request    string
		}
		if !opsInput(c, &in) {
			return
		}
		if strings.Trim(in.Request, "0123456789abcdef") != "" {
			driveFail(c, "交易编号无效")
			return
		}
		if !allowPoints(c) {
			return
		}
		opsResult(c, nil, s.BuyTraffic(c, uid, in.GB, in.Points, in.Request))
		return
	}
	p, e := s.LinkPolicy(c)
	if e != nil {
		opsResult(c, nil, e)
		return
	}
	a, e := s.Traffic(c, uid)
	channel := ""
	g, err := speedSettings(c)
	if err != nil {
		driveFail(c, "无法读取商店设置")
		return
	}
	if !g.points() {
		p.Points = 0
	}
	if !g.online() {
		p.Cents = 0
	}
	if p.Meter && p.Cents > 0 {
		channel = g.Channel
	}
	opsResult(c, gin.H{"policy": p, "account": a, "channel": channel}, e)
}
func ShareReviews(c *gin.Context) {
	s := opsStore(c)
	c.Header("Cache-Control", "no-store")
	if c.Request.Method == "POST" {
		var v operations.Review
		if !opsInput(c, &v) {
			return
		}
		opsResult(c, nil, s.Decide(c, inventory.UserFromContext(c).ID, v))
		return
	}
	if c.Param("id") != "" {
		id, ok := opsID(c)
		if !ok {
			return
		}
		v, e := s.Published(c, int(id))
		if e != nil {
			driveFail(c, "分享已更新或撤销，请刷新")
			return
		}
		if c.Query("file") == "" {
			opsResult(c, v, nil)
			return
		}
		fid, _ := strconv.Atoi(c.Query("file"))
		if v.Digest == c.Query("digest") {
			for _, f := range v.Files {
				if f.ID == fid && f.Entity > 0 && !f.Folder && f.Owner == v.Owner {
					dep := dependency.FromContext(c)
					m := manager.NewFileManager(dep, inventory.UserFromContext(c))
					defer m.Recycle()
					src, err := m.GetEntitySource(c, f.Entity)
					if err != nil {
						break
					}
					defer src.Close()
					explorer.ServePublished(c, s, v.Owner, src, f.Name, true, false)
					return
				}
			}
		}
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	page, err := strconv.Atoi(c.DefaultQuery("page", "0"))
	if err != nil || page < 0 || page > 1000000 {
		driveFail(c, "页码无效")
		return
	}
	list, e := s.ReviewQueue(c, page)
	opsResult(c, list, e)
}
