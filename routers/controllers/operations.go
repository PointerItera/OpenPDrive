package controllers

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cloudreve/Cloudreve/v4/application/dependency"
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/cloudreve/Cloudreve/v4/pkg/hashid"
	"github.com/cloudreve/Cloudreve/v4/pkg/serializer"
	"github.com/gin-gonic/gin"
)

func opsStore(c *gin.Context) operations.Store {
	dep := dependency.FromContext(c)
	return operations.Store{DB: dep.DBClient(), Dialect: dep.ConfigProvider().Database().Type}
}
func opsResult(c *gin.Context, data any, err error) {
	switch {
	case errors.Is(err, operations.ErrPlanChanged), errors.Is(err, operations.ErrQuota), errors.Is(err, operations.ErrGroup), errors.Is(err, operations.ErrPeriod), errors.Is(err, operations.ErrCurrent), errors.Is(err, operations.ErrFunds), errors.Is(err, operations.ErrRefund):
		c.JSON(200, serializer.ParamErr(c, err.Error(), nil))
	case errors.Is(err, operations.ErrConflict):
		c.JSON(200, serializer.ErrWithDetails(c, 409, "记录已处理、重复提交或已失效，请刷新后重试。", nil))
	case err != nil:
		dependency.FromContext(c).Logger().Error("Operations: %v", err)
		c.JSON(200, serializer.DBErr(c, "无法完成操作", err))
	default:
		c.JSON(200, serializer.Response{Data: data})
	}
}
func opsInput(c *gin.Context, dst any) bool {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 24<<10)
	if c.ShouldBindJSON(dst) != nil {
		c.JSON(200, serializer.ParamErr(c, "请检查输入内容", nil))
		return false
	}
	return true
}
func opsID(c *gin.Context) (int64, bool) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id < 1 {
		c.JSON(200, serializer.ParamErr(c, "无效编号", nil))
		return 0, false
	}
	return id, true
}
func opsText(value string, limit int) bool {
	return strings.TrimSpace(value) != "" && utf8.RuneCountInString(value) <= limit && !strings.ContainsRune(value, 0)
}
func OperationsList(kind string, personal bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var q struct {
			Page     int    `form:"page,default=1" binding:"min=1,max=1000000"`
			Search   string `form:"q" binding:"max=100"`
			State    string `form:"state" binding:"max=20"`
			Category string `form:"category" binding:"max=30"`
			Start    int64  `form:"start" binding:"min=0"`
			End      int64  `form:"end" binding:"min=0"`
		}
		if c.ShouldBindQuery(&q) != nil {
			c.JSON(200, serializer.ParamErr(c, "筛选条件无效", nil))
			return
		}
		f := operations.Filter{Page: q.Page, Query: strings.TrimSpace(q.Search), State: q.State, Category: q.Category, Start: q.Start, End: q.End}
		if personal {
			f.User = inventory.UserFromContext(c).ID
		}
		page, err := opsStore(c).List(c, kind, f)
		opsResult(c, page, err)
	}
}

// Never expose an unavailable method to the storefront. The POST handlers
// independently enforce these rules, including stale or cached storefronts.
func (g speedConfig) storefront(p operations.Plan) (operations.Plan, bool) {
	if p.Cents > 0 {
		return p, g.ShopMode == "" || g.ShopMode == "both"
	}
	if !g.points() {
		p.Points, p.Monthly, p.Yearly = 0, 0, 0
	}
	if !g.online() {
		p.QuotaCents, p.MonthlyCents, p.YearlyCents = 0, 0, 0
	} else {
		p.Channel = g.Channel
	}
	return p, p.Points+p.Monthly+p.Yearly+p.QuotaCents+p.MonthlyCents+p.YearlyCents > 0
}
func ListPlans(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	admin := strings.Contains(c.FullPath(), "/admin/")
	config, err := speedSettings(c)
	if err != nil && !admin {
		driveFail(c, "无法读取商店支付设置，请联系管理员")
		return
	}
	s := opsStore(c)
	def := dependency.FromContext(c).SettingProvider().DefaultGroup(c)
	groups, e := s.SaleGroups(c, def)
	if e != nil {
		opsResult(c, nil, e)
		return
	}
	plans, e := s.Plans(c)
	if e != nil {
		opsResult(c, nil, e)
		return
	}
	valid := map[int]operations.GroupChoice{}
	for _, g := range groups {
		valid[g.ID] = g
	}
	out := []operations.Plan{}
	for _, p := range plans {
		p.PrimaryPrice = config.primaryPrice()
		if !admin {
			var visible bool
			p, visible = config.storefront(p)
			if !visible {
				continue
			}
		}
		if g, ok := valid[p.GroupID]; ok {
			p.GroupName = g.Name
			p.Capacity = g.Capacity
			out = append(out, p)
		} else if p.GroupID == 0 || admin {
			out = append(out, p)
		}
	}
	opsResult(c, out, nil)
}
func PlanGroups(c *gin.Context) {
	groups, e := opsStore(c).SaleGroups(c, dependency.FromContext(c).SettingProvider().DefaultGroup(c))
	opsResult(c, groups, e)
}
func Membership(c *gin.Context) {
	s := opsStore(c)
	me := inventory.UserFromContext(c)
	m, e := s.Subscription(c, me.ID)
	if e != nil {
		opsResult(c, nil, e)
		return
	}
	extra, e := operations.ExtraBytes(c, s.DB, me.ID)
	if e != nil {
		opsResult(c, nil, e)
		return
	}
	g, e := s.DB.Group.Get(c, me.GroupUsers)
	if e != nil {
		opsResult(c, nil, e)
		return
	}
	balance, e := s.Balance(c, me.ID)
	opsResult(c, gin.H{"extra": extra, "used": me.Storage, "total": g.MaxStorage + extra, "balance": balance, "membership": m, "can_buy": operations.CanPurchase(me), "current_group": me.GroupUsers}, e)
}
func RedeemPlan(c *gin.Context) {
	if !allowPoints(c) {
		return
	}
	id, ok := opsID(c)
	if !ok {
		return
	}
	var input operations.Purchase
	if !opsInput(c, &input) {
		return
	}
	e := opsStore(c).Purchase(c, inventory.UserFromContext(c).ID, dependency.FromContext(c).SettingProvider().DefaultGroup(c), id, input, time.Now().UnixMilli())
	opsResult(c, nil, e)
}
func SavePlan(c *gin.Context) {
	var p operations.Plan
	if !opsInput(c, &p) {
		return
	}
	p.Title = strings.TrimSpace(p.Title)
	p.Instructions = strings.TrimSpace(p.Instructions)
	if !opsText(p.Title, 80) || (p.Instructions != "" && !opsText(p.Instructions, 800)) {
		c.JSON(200, serializer.ParamErr(c, "请检查套餐名称、价格和权益说明", nil))
		return
	}
	def := dependency.FromContext(c).SettingProvider().DefaultGroup(c)
	if c.Request.Method == http.MethodPut {
		if id, ok := opsID(c); ok {
			opsResult(c, nil, opsStore(c).EditPlan(c, id, p, def))
		}
		return
	}
	opsResult(c, nil, opsStore(c).Publish(c, p, def))
}
func RetirePlan(c *gin.Context) {
	if id, ok := opsID(c); ok {
		opsResult(c, nil, opsStore(c).Retire(c, id))
	}
}
func PlaceOrder(c *gin.Context) {
	g, e := speedSettings(c)
	if e != nil || (g.ShopMode != "" && g.ShopMode != "both") {
		driveFail(c, "线下下单暂未开放")
		return
	}
	if id, ok := opsID(c); ok {
		var input struct {
			Revision int64 `json:"revision"`
		}
		if c.Request.ContentLength != 0 && !opsInput(c, &input) {
			return
		}
		opsResult(c, nil, opsStore(c).Order(c, inventory.UserFromContext(c).ID, id, input.Revision))
	}
}
func ChangeOrder(admin bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := opsID(c)
		if !ok {
			return
		}
		state := "cancelled"
		if admin {
			var input struct {
				State string `json:"state" binding:"required,oneof=paid refunded cancelled"`
			}
			if !opsInput(c, &input) {
				return
			}
			state = input.State
		}
		c.Set("ops.action", map[string]string{"paid": "确认收款", "refunded": "登记退款", "cancelled": "取消订单"}[state])
		opsResult(c, nil, opsStore(c).ChangeOrder(c, inventory.UserFromContext(c).ID, id, state, admin))
	}
}
func ReportSharedLink(c *gin.Context) {
	var input operations.Report
	if !opsInput(c, &input) {
		return
	}
	allowed := map[string]bool{"版权侵权": true, "诈骗或钓鱼": true, "恶意软件": true, "违法内容": true, "隐私泄露": true, "其他": true}
	if !allowed[input.Reason] || !opsText(input.Details, 1500) {
		c.JSON(200, serializer.ParamErr(c, "请填写举报原因和说明", nil))
		return
	}
	ctx := context.WithValue(c, inventory.LoadShareFile{}, true)
	ctx = context.WithValue(ctx, inventory.LoadShareUser{}, true)
	share, err := dependency.FromContext(c).ShareClient().GetByID(ctx, hashid.FromContext(c))
	if err != nil || inventory.IsValidShare(share) != nil {
		c.JSON(200, serializer.ErrWithDetails(c, 404, "分享已失效", nil))
		return
	}
	user := inventory.UserFromContext(c).ID
	if user == share.Edges.User.ID {
		c.JSON(200, serializer.ParamErr(c, "请在我的分享中管理自己的链接", nil))
		return
	}
	// Never disclose a password-protected file name to the reporter.
	name := share.Edges.File.Name
	if share.Password != "" {
		name = "加密分享"
	}
	opsResult(c, nil, opsStore(c).ReportShare(c, user, share.ID, share.Edges.User.ID, c.Param("id"), name, input))
}
func ReviewReport(c *gin.Context) {
	id, ok := opsID(c)
	if !ok {
		return
	}
	var input struct {
		State string `json:"state" binding:"oneof=dismissed disabled resolved"`
		Reply string `json:"reply"`
	}
	if !opsInput(c, &input) {
		return
	}
	if !opsText(input.Reply, 800) {
		c.JSON(200, serializer.ParamErr(c, "请填写处理说明", nil))
		return
	}
	c.Set("ops.action", map[string]string{"disabled": "停用分享", "resolved": "完成处理", "dismissed": "驳回举报"}[input.State])
	opsResult(c, nil, opsStore(c).Review(c, inventory.UserFromContext(c).ID, id, input.State, strings.TrimSpace(input.Reply)))
}
