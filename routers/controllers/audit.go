package controllers

import (
	"bytes"
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/cloudreve/Cloudreve/v4/application/constants"
	"github.com/cloudreve/Cloudreve/v4/application/dependency"
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/gin-gonic/gin"
)

// Limit logging to selected business actions. Never store request bodies,
// query strings, credentials, content or response payloads.
var audited = map[string][2]string{
	"PUT /admin/drive":                {"admin", "配置支付与 AI"},
	"PUT /admin/drive/storage":        {"admin", "配置存储池"},
	"POST /admin/drive/adjust":        {"order", "调整积分"},
	"POST /drive/rooms":               {"share", "发起协作"},
	"DELETE /drive/rooms/:code":       {"share", "停止协作"},
	"POST /drive/link/:code/:action":  {"share", "协作操作"},
	"POST /drive/sort/:step":          {"file", "智能整理"},
	"POST /drive/verify":              {"order", "爱发电核单"},
	"POST /session/token":             {"account", "登录"},
	"POST /session/token/2fa":         {"account", "两步验证"},
	"DELETE /session/token":           {"account", "退出登录"},
	"POST /user":                      {"account", "注册账号"},
	"PATCH /user/setting":             {"account", "更改个人设置"},
	"POST /file/create":               {"file", "新建文件或目录"},
	"POST /file/rename":               {"file", "重命名"},
	"POST /file/move":                 {"file", "移动或复制"},
	"POST /file/url":                  {"file", "获取下载链接"},
	"PUT /file/upload":                {"file", "创建上传会话"},
	"PUT /file/content":               {"file", "保存文件"},
	"DELETE /file":                    {"file", "删除文件"},
	"DELETE /file/trash":              {"file", "清空回收站"},
	"POST /file/restore":              {"file", "恢复文件"},
	"PUT /share":                      {"share", "创建分享"},
	"POST /share/:id":                 {"share", "更新分享"},
	"DELETE /share/:id":               {"share", "删除分享"},
	"DELETE /share":                   {"share", "批量删除分享"},
	"POST /share/report/:id":          {"report", "提交举报"},
	"POST /admin/reports/:id":         {"report", "审核举报"},
	"POST /admin/plans":               {"order", "上架套餐"},
	"PUT /admin/plans/:id":            {"order", "编辑套餐"},
	"DELETE /admin/plans/:id":         {"order", "下架套餐"},
	"POST /plans/:id/redeem":          {"order", "积分购买用户组"},
	"POST /orders/:id":                {"order", "提交订单"},
	"DELETE /orders/:id":              {"order", "取消订单"},
	"POST /admin/orders/:id":          {"order", "更新订单"},
	"POST /admin/announcements":       {"admin", "发布公告"},
	"DELETE /admin/announcements/:id": {"admin", "撤回公告"},
	"PATCH /admin/settings":           {"admin", "更新站点设置"},
	"PUT /admin/user":                 {"admin", "创建用户"},
	"PUT /admin/user/:id":             {"admin", "修改用户"},
	"POST /admin/user/batch/delete":   {"admin", "删除用户"},
	"PUT /admin/group":                {"admin", "创建用户组"},
	"PUT /admin/group/:id":            {"admin", "修改用户组"},
	"DELETE /admin/group/:id":         {"admin", "删除用户组"},
	"POST /admin/share/batch/delete":  {"admin", "删除分享链接"},
	"POST /admin/file/batch/delete":   {"admin", "删除文件"},
}

// Cloudreve returns HTTP 200 for business errors. Response.Code is the
// first serialized field. Inspect only its numeric prefix, never buffer data.
type outcomeWriter struct {
	gin.ResponseWriter
	outcome string
}

func (w *outcomeWriter) Write(b []byte) (int, error) {
	if w.outcome == "" {
		w.outcome = "failed"
		if bytes.HasPrefix(b, []byte(`{"code":0,`)) {
			w.outcome = "success"
		}
		if bytes.HasPrefix(b, []byte(`{"code":203,`)) {
			w.outcome = "pending"
		}
	}
	return w.ResponseWriter.Write(b)
}
func AuditOperations(c *gin.Context) {
	route := c.Request.Method + " " + strings.TrimPrefix(c.FullPath(), constants.APIPrefix)
	event, ok := audited[route]
	if !ok {
		return
	}
	w := &outcomeWriter{ResponseWriter: c.Writer}
	c.Writer = w
	c.Next()
	c.Writer = w.ResponseWriter
	if w.outcome == "" {
		return
	}
	actor := 0
	if u := inventory.UserFromContext(c); u != nil {
		actor = u.ID
	}
	if label := c.GetString("ops.action"); label != "" {
		event[1] = label
	}
	target := c.Param("id")
	if len(target) > 100 {
		target = ""
	}
	if route == "POST /orders/:id" || route == "DELETE /admin/plans/:id" || route == "PUT /admin/plans/:id" {
		target = "套餐 " + target
	}
	if route == "POST /admin/orders/:id" || route == "DELETE /orders/:id" {
		target = "订单 " + target
	}
	if route == "POST /admin/reports/:id" {
		target = "举报 " + target
	}
	if route == "POST /share/report/:id" {
		target = "分享 " + target
	}
	if route == "POST /session/token" && actor > 0 {
		target = "用户 " + strconv.Itoa(actor)
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 3*time.Second)
	defer cancel()
	if err := opsStore(c).Log(ctx, actor, event[0], event[1], target, w.outcome, c.ClientIP()); err != nil {
		dependency.FromContext(c).Logger().Warning("Failed to save event: %v", err)
	}
}
