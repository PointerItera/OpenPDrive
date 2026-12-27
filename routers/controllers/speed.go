package controllers

import (
	"context"
	"crypto/md5"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/cloudreve/Cloudreve/v4/application/dependency"
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/gin-gonic/gin"
)

// SpeedOnline V1 uses a form submitted by the browser. Keep both the
// checkout and the server-to-server query on the documented HTTPS host.
const speedOrigin = "https://dash.speedonline.cc"
const speedSlot = "speedonline.v1"
const speedCallback = "/api/v4/drive/speed/"

var speedPID = regexp.MustCompile("^[1-9][0-9]{0,17}$")
var speedCode = regexp.MustCompile("^SP[a-f0-9]{30}$")
var speedTrade = regexp.MustCompile("^[a-zA-Z0-9_-]{1,64}$")
var speedMoney = regexp.MustCompile("^[0-9]{1,7}([.][0-9]{1,2})?$")
var speedSlots = make(chan struct{}, 6)

func (g speedConfig) online() bool { return g.Enabled && g.ShopMode != "points" }
func (g speedConfig) points() bool { return g.ShopMode != "api" }
func allowPoints(c *gin.Context) bool {
	g, e := speedSettings(c)
	if e != nil || !g.points() {
		driveFail(c, "商店积分支付暂未开放，请刷新后选择其他支付方式")
		return false
	}
	return true
}

type speedConfig struct {
	ShopMode                string
	ShopPrimaryPrice        string
	Enabled                 bool
	PID, Key, Site, Channel string
	Rate, Minimum           int64
}

// A display preference only. The storefront still filters prices by ShopMode.
func (g speedConfig) primaryPrice() string {
	if g.ShopPrimaryPrice == "points" {
		return "points"
	}
	return "yuan"
}

func speedSettings(c *gin.Context) (speedConfig, error) {
	var g speedConfig
	raw, err := opsStore(c).Lookup(c, speedSlot)
	if err != nil || raw == "" {
		return speedConfig{Rate: 100, Minimum: 100, Channel: "auto"}, err
	}
	a, err := vault(false)
	if err != nil {
		return g, err
	}
	data, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		return g, err
	}
	data, err = a.Open(nil, nil, data, []byte(speedSlot))
	if err != nil {
		return g, err
	}
	err = json.Unmarshal(data, &g)
	return g, err
}

func (g *speedConfig) prepare(old speedConfig) string {
	if g.ShopMode == "" {
		g.ShopMode = old.ShopMode
	}
	if g.ShopMode != "" && g.ShopMode != "both" && g.ShopMode != "api" && g.ShopMode != "points" {
		return "请选择有效的商店支付模式"
	}
	if g.ShopMode == "api" && !g.Enabled {
		return "仅在线支付时，请开启并配置支付接口"
	}
	if g.ShopPrimaryPrice == "" {
		g.ShopPrimaryPrice = old.primaryPrice()
	}
	if g.ShopPrimaryPrice != "yuan" && g.ShopPrimaryPrice != "points" {
		return "请选择人民币或积分作为商店主价格"
	}
	g.PID = strings.TrimSpace(g.PID)
	g.Key = strings.TrimSpace(g.Key)
	if g.Key == "" && g.PID == old.PID {
		g.Key = old.Key
	}
	g.Site = strings.TrimRight(strings.TrimSpace(g.Site), "/")
	u, err := url.Parse(g.Site)
	if g.Site != "" && (err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || g.Site != "https://"+u.Host || strings.ContainsAny(g.Site, "&?#")) {
		return "请填写云盘的公网 HTTPS 地址，去掉路径和参数"
	}
	if g.Channel != "auto" && g.Channel != "alipay" && g.Channel != "wxpay" {
		return "请选择收银台、支付宝或微信支付"
	}
	if g.Rate < 1 || g.Rate > 100000 || g.Minimum < 1 || g.Minimum > 1000000 || g.Minimum*g.Rate < 100 || g.Minimum*g.Rate > 1000000000 {
		return "请检查充值比例和最低金额，单笔应到账 1 至 1000 万积分"
	}
	if g.Enabled && (!speedPID.MatchString(g.PID) || g.Site == "" || !opsText(g.Key, 256)) {
		return "请填写商户 PID、V1 商户密钥及本站地址。更换商户需重新填写密钥"
	}
	return ""
}

func SpeedAdmin(c *gin.Context) {
	configMu.Lock()
	defer configMu.Unlock()
	g, err := speedSettings(c)
	if err != nil {
		driveFail(c, "无法读取支付配置，请检查 data/openpdrive.key")
		return
	}
	if c.Request.Method == "PUT" {
		var next speedConfig
		if !opsInput(c, &next) {
			return
		}
		if msg := next.prepare(g); msg != "" {
			driveFail(c, msg)
			return
		}
		a, err := vault(true)
		if err != nil {
			driveFail(c, "无法保存支付密钥")
			return
		}
		raw, err := json.Marshal(next)
		if err != nil {
			driveResult(c, nil, err)
			return
		}
		sealed := a.Seal(nil, nil, raw, []byte(speedSlot))
		if err = opsStore(c).Put(c, speedSlot, base64.StdEncoding.EncodeToString(sealed)); err != nil {
			driveResult(c, nil, err)
			return
		}
		g = next
	}
	saved := g.Key != ""
	g.Key = ""
	g.ShopPrimaryPrice = g.primaryPrice()
	c.Header("Cache-Control", "no-store")
	driveResult(c, gin.H{"config": g, "saved": saved}, nil)
}

func SpeedInfo(c *gin.Context) {
	g, err := speedSettings(c)
	if err != nil {
		driveResult(c, nil, err)
		return
	}
	orders, err := opsStore(c).SpeedHistory(c, inventory.UserFromContext(c).ID)
	driveResult(c, gin.H{"enabled": g.Enabled, "rate": g.Rate, "minimum": g.Minimum, "channel": g.Channel, "orders": orders}, err)
}

// https://dash.speedonline.cc/doc_old.html — sort raw UTF-8 values before form encoding.
func speedSign(q url.Values, key string) string {
	names := make([]string, 0, len(q))
	for k := range q {
		if k != "sign" && k != "sign_type" && q.Get(k) != "" {
			names = append(names, k)
		}
	}
	sort.Strings(names)
	fields := make([]string, 0, len(names))
	for _, k := range names {
		fields = append(fields, k+"="+q.Get(k))
	}
	return fmt.Sprintf("%x", md5.Sum([]byte(strings.Join(fields, "&")+key)))
}

func speedName(points int64) string       { return fmt.Sprintf("云盘充值 %d 积分", points) }
func speedPrice(cents int64) string       { return fmt.Sprintf("%d.%02d", cents/100, cents%100) }
func speedPlan(pid, method string) string { return "speed:" + pid + ":" + method }

func productName(o operations.Charge) string {
	if operations.IsShop(o.Plan) {
		return "云盘商店订单"
	}
	if gb := operations.TrafficGB(o.Plan); gb > 0 {
		return fmt.Sprintf("直链流量包 %d GiB", gb)
	}
	return speedName(o.Points)
}
func (g speedConfig) form(o operations.Charge) map[string]string {
	q := url.Values{
		"pid": {g.PID}, "out_trade_no": {o.Code}, "name": {productName(o)}, "money": {speedPrice(o.Cents)},
		"notify_url": {g.Site + speedCallback + "notify"}, "return_url": {g.Site + speedCallback + "return"}, "sign_type": {"MD5"},
	}
	if g.Channel != "auto" {
		q.Set("type", g.Channel)
	}
	q.Set("sign", speedSign(q, g.Key))
	fields := map[string]string{}
	for k := range q {
		fields[k] = q.Get(k)
	}
	return fields
}

func SpeedCreate(c *gin.Context) {
	var input struct {
		operations.Checkout
		Cents, Points, GB int64
		Channel           string
	}
	if !opsInput(c, &input) {
		return
	}
	g, err := speedSettings(c)
	if err != nil || !g.Enabled {
		driveFail(c, "在线充值暂未开放")
		return
	}
	plan := speedPlan(g.PID, g.Channel)
	if input.PlanID != 0 {
		if !g.online() || input.GB != 0 || input.Channel != g.Channel || input.Points != 0 {
			driveFail(c, "在线支付设置已更改，请刷新后重试")
			return
		}
		plan += ":shop"
	} else if input.GB != 0 {
		p, e := opsStore(c).LinkPolicy(c)
		if !g.online() || e != nil || !p.Meter || p.Cents <= 0 || input.Points != 0 || p.Cents != input.Cents || p.GB != input.GB || input.Channel != g.Channel {
			driveFail(c, "流量包或支付设置有变，请刷新后重新确认")
			return
		}
		plan += fmt.Sprintf(":traffic:%d", p.GB)
	} else if input.Cents < g.Minimum || input.Cents > 1000000 || input.Points < 1 || input.Points > 10000000 || input.Points != input.Cents*g.Rate/100 || input.Channel != g.Channel {
		driveFail(c, "充值金额或支付设置有变，请刷新后重新确认")
		return
	}
	o := operations.Charge{Code: "SP" + driveID()[:30], UID: inventory.UserFromContext(c).ID, Plan: plan, Cents: input.Cents, Points: input.Points}
	if input.PlanID != 0 {
		err = opsStore(c).StartCheckout(c, o, input.Checkout, dependency.FromContext(c).SettingProvider().DefaultGroup(c))
		if err != nil {
			opsResult(c, nil, err)
			return
		}
	} else if err = opsStore(c).StartCharge(c, o); err != nil {
		driveResult(c, nil, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	driveResult(c, gin.H{"action": speedOrigin + "/submit.php", "fields": g.form(o)}, nil)
}

func (g speedConfig) matches(o operations.Charge, q url.Values) bool {
	method := q.Get("type")
	amount := q.Get("money")
	if !speedMoney.MatchString(amount) {
		return false
	}
	if !strings.Contains(amount, ".") {
		amount += ".00"
	} else if amount[len(amount)-2] == '.' {
		amount += "0"
	}
	suffix := ""
	if operations.IsShop(o.Plan) {
		suffix = ":shop"
	}
	if gb := operations.TrafficGB(o.Plan); gb > 0 {
		suffix = fmt.Sprintf(":traffic:%d", gb)
	}
	return g.Key != "" && speedPID.MatchString(g.PID) && q.Get("pid") == g.PID && q.Get("out_trade_no") == o.Code &&
		(method == "alipay" || method == "wxpay") && (o.Plan == speedPlan(g.PID, "auto")+suffix || o.Plan == speedPlan(g.PID, method)+suffix) &&
		q.Get("name") == productName(o) && speedTrade.MatchString(q.Get("trade_no")) && amount == speedPrice(o.Cents)
}

func (g speedConfig) authentic(q url.Values) bool {
	if g.Key == "" || q.Get("sign_type") != "MD5" || q.Get("trade_status") != "TRADE_SUCCESS" || !speedCode.MatchString(q.Get("out_trade_no")) {
		return false
	}
	for k, v := range q {
		if len(v) != 1 || strings.ContainsAny(k, "&=") || strings.Contains(v[0], "&") {
			return false
		}
	}
	return subtle.ConstantTimeCompare([]byte(speedSign(q, g.Key)), []byte(q.Get("sign"))) == 1
}

// Turning off new orders still allows outstanding payments to settle.
func settleSpeed(c *gin.Context, s operations.Store, o operations.Charge, trade string) error {
	if operations.IsShop(o.Plan) {
		return s.SettleCheckout(c, o, trade, dependency.FromContext(c).SettingProvider().DefaultGroup(c))
	}
	return s.FinishSpeed(c, o, trade)
}
func SpeedNotify(c *gin.Context) {
	q, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err == nil && len(c.Request.URL.RawQuery) < 4096 {
		g, err := speedSettings(c)
		if err == nil && g.authentic(q) {
			s := opsStore(c)
			o, err := s.SpeedOrder(c, q.Get("out_trade_no"), 0)
			if err == nil && g.matches(o, q) && settleSpeed(c, s, o, q.Get("trade_no")) == nil {
				c.String(200, "success")
				return
			}
		}
	}
	c.String(400, "fail")
}

// Browser redirects are never proof of payment. Strip gateway parameters.
func SpeedReturn(c *gin.Context) {
	target := "/wallet"
	if code := c.Query("out_trade_no"); speedCode.MatchString(code) {
		target += "?payment=" + code
	}
	c.Header("Referrer-Policy", "no-referrer")
	c.Redirect(http.StatusSeeOther, target)
}

func (g speedConfig) query(ctx context.Context, o operations.Charge, client *http.Client) string {
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	args := url.Values{"act": {"order"}, "pid": {g.PID}, "key": {g.Key}, "out_trade_no": {o.Code}}
	req, err := http.NewRequestWithContext(ctx, "GET", speedOrigin+"/api.php?"+args.Encode(), nil)
	if err != nil {
		return ""
	}
	res, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return ""
	}
	var row map[string]any
	dec := json.NewDecoder(io.LimitReader(res.Body, 32<<10))
	dec.UseNumber()
	if dec.Decode(&row) != nil {
		return ""
	}
	fields := url.Values{}
	for k, v := range row {
		fields.Set(k, fmt.Sprint(v))
	}
	if fields.Get("code") != "1" || fields.Get("status") != "1" || !g.matches(o, fields) {
		return ""
	}
	return fields.Get("trade_no")
}

func SpeedCheck(c *gin.Context) {
	var in struct{ Code string }
	if !opsInput(c, &in) {
		return
	}
	if !speedCode.MatchString(in.Code) {
		driveFail(c, "订单号无效")
		return
	}
	s := opsStore(c)
	o, err := s.SpeedOrder(c, in.Code, inventory.UserFromContext(c).ID)
	if err != nil {
		driveFail(c, "未找到该支付订单")
		return
	}
	if o.Trade == "" {
		g, e := speedSettings(c)
		if e != nil || g.Key == "" || !strings.HasPrefix(o.Plan, "speed:"+g.PID+":") {
			driveFail(c, "支付商户已变更，请联系管理员核对订单")
			return
		}
		select {
		case speedSlots <- struct{}{}:
			defer func() { <-speedSlots }()
		default:
			driveFail(c, "查询繁忙，请稍后重试")
			return
		}
		trade := g.query(c.Request.Context(), o, gatewayHTTP)
		if trade == "" {
			driveFail(c, "暂未确认到账，请稍后核验。已付款请勿重复支付。")
			return
		}
		err = settleSpeed(c, s, o, trade)
	}
	if operations.IsShop(o.Plan) {
		if err != nil {
			opsResult(c, nil, err)
			return
		}
		state, e := s.CheckoutState(c, o.Code, o.UID)
		opsResult(c, gin.H{"State": state}, e)
		return
	}
	if gb := operations.TrafficGB(o.Plan); gb > 0 {
		driveResult(c, gin.H{"GB": gb}, err)
		return
	}
	driveResult(c, o.Points, err)
}

func NewGift(c *gin.Context) {
	var in struct{ Points int64 }
	if !opsInput(c, &in) {
		return
	}
	code := driveID()
	c.Header("Cache-Control", "no-store")
	err := opsStore(c).IssueGift(c, inventory.UserFromContext(c).ID, code, in.Points)
	driveResult(c, code, err)
}

func UseGift(c *gin.Context) {
	var in struct{ Code string }
	if !opsInput(c, &in) {
		return
	}
	code := strings.ToLower(strings.TrimSpace(in.Code))
	if len(code) != 32 {
		driveFail(c, "请输入完整的兑换码")
		return
	}
	points, err := opsStore(c).RedeemGift(c, inventory.UserFromContext(c).ID, code)
	if err != nil {
		driveFail(c, "兑换码无效或已使用")
		return
	}
	driveResult(c, points, nil)
}
