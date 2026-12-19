package controllers

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/md5"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/cloudreve/Cloudreve/v4/application/constants"
	"github.com/cloudreve/Cloudreve/v4/application/dependency"
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/cloudreve/Cloudreve/v4/pkg/serializer"
	"github.com/cloudreve/Cloudreve/v4/pkg/util"
	"github.com/gin-gonic/gin"
)

type gateway struct {
	Base, Model, Creator, Token, Plan, Payment string
	Keys                                       []string
	Rate, Limit, Cents, Points                 int64
	AI, Pay                                    bool
}

func driveID() string                      { var b [16]byte; rand.Read(b[:]); return hex.EncodeToString(b[:]) }
func driveFail(c *gin.Context, msg string) { c.JSON(200, serializer.ErrWithDetails(c, 400, msg, nil)) }
func driveResult(c *gin.Context, data any, e error) {
	if e == nil {
		c.JSON(200, serializer.Response{Data: data})
		return
	}
	if errors.Is(e, operations.ErrFunds) {
		driveFail(c, e.Error())
		return
	}
	driveFail(c, "操作失败，请检查权限、内容和记录是否有效")
}

var configMu sync.Mutex

func vault(create bool) (cipher.AEAD, error) {
	p := util.DataPath("openpdrive.key")
	key, e := os.ReadFile(p)
	if os.IsNotExist(e) && create {
		key = make([]byte, 32)
		rand.Read(key)
		f, err := os.OpenFile(p, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return nil, err
		}
		_, e = f.Write(key)
		f.Close()
	}
	if e != nil {
		return nil, e
	}
	block, e := aes.NewCipher(key)
	if e != nil {
		return nil, e
	}
	return cipher.NewGCMWithRandomNonce(block)
}
func config(c *gin.Context) (gateway, error) {
	var g gateway
	data, e := opsStore(c).Lookup(c, "gateway")
	if e != nil {
		return g, e
	}
	if data == "" {
		return gateway{Base: "https://api.openai.com/v1", Rate: 1, Limit: 10, Cents: 500, Points: 500, Keys: []string{}}, nil
	}
	a, e := vault(false)
	if e != nil {
		return g, e
	}
	raw, e := base64.StdEncoding.DecodeString(data)
	if e != nil {
		return g, e
	}
	raw, e = a.Open(nil, nil, raw, []byte("OpenPDrive"))
	if e != nil {
		return g, e
	}
	e = json.Unmarshal(raw, &g)
	return g, e
}

var afdPlanPattern = regexp.MustCompile("^[A-Za-z0-9_-]{1,96}$")

// Accept copied plan_id parameters, but only use the bare ID for settlement.
// Rebuild old order links on the existing payment host, never forward arbitrary URLs.
func normalizePayment(g *gateway) error {
	g.Plan = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(g.Plan), "plan_id="))
	g.Payment = strings.TrimSpace(g.Payment)
	if g.Payment == "" {
		g.Payment = "https://afdian.com/order/create?product_type=0"
	}
	u, err := url.Parse(g.Payment)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Fragment != "" || u.Opaque != "" {
		return errors.New("方案链接格式错误，请粘贴完整的爱发电 HTTPS 订单链接")
	}
	orderPage := u.Path == "/order/create" || u.Path == "/order/create/"
	switch strings.ToLower(u.Host) {
	case "ifdian.net", "afdian.net", "ifdian.net:443", "afdian.net:443":
		if !orderPage {
			return errors.New("该域名仅支持 /order/create 方案链接")
		}
	case "afdian.com", "afdian.com:443":
	default:
		return errors.New("方案链接域名无效，请使用爱发电的 HTTPS 订单链接")
	}
	q, err := url.ParseQuery(u.RawQuery)
	if err != nil || len(q["plan_id"]) > 1 {
		return errors.New("方案链接参数无效，请检查是否重复填写 plan_id")
	}
	id := strings.TrimSpace(q.Get("plan_id"))
	if g.Plan == "" {
		g.Plan = id
	}
	if !afdPlanPattern.MatchString(g.Plan) {
		return errors.New("请填写有效的方案 ID，或粘贴带有 plan_id 的方案链接")
	}
	if id != "" && id != g.Plan {
		return errors.New("方案 ID 与链接中的 plan_id 不一致，请核对或清空方案 ID 后重试")
	}
	if orderPage || q.Has("plan_id") {
		q.Set("plan_id", g.Plan)
	}
	q.Del("remark")
	u.Host = "afdian.com"
	u.RawQuery = q.Encode()
	g.Payment = u.String()
	switch {
	case !opsText(g.Creator, 96):
		return errors.New("请填写创作者 user_id")
	case !opsText(g.Token, 512):
		return errors.New("请填写该创作者的 API Token，更换创作者后需要重新填写")
	case g.Cents < 1 || g.Cents > 10000000:
		return errors.New("实付金额应为 1 至 10000000 分")
	case g.Points < 1 || g.Points > 10000000:
		return errors.New("到账积分应为 1 至 10000000")
	}
	return nil
}

func (g gateway) checkout(code string) (string, error) {
	u, err := url.Parse(g.Payment)
	if err != nil || u.User != nil || u.Scheme != "https" || u.Host != "afdian.com" {
		return "", errors.New("无效的爱发电方案链接")
	}
	q := u.Query()
	q.Set("remark", code)
	u.RawQuery = q.Encode()
	return u.String(), nil
}

func DriveAdmin(c *gin.Context) {
	configMu.Lock()
	defer configMu.Unlock()
	g, e := config(c)
	if e != nil {
		driveFail(c, "无法读取配置，请检查 data/openpdrive.key")
		return
	}
	if c.Request.Method == "PUT" {
		var x gateway
		if !opsInput(c, &x) {
			return
		}
		x.Base = strings.TrimRight(strings.TrimSpace(x.Base), "/")
		if len(x.Keys) == 0 && x.Base == g.Base {
			x.Keys = g.Keys
		}
		x.Creator = strings.TrimSpace(x.Creator)
		x.Token = strings.TrimSpace(x.Token)
		if x.Token == "" && x.Creator == strings.TrimSpace(g.Creator) {
			x.Token = g.Token
		}
		u, err := url.Parse(x.Base)
		if err != nil || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Hostname() == "" || (u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost"))) || x.Rate < 1 || x.Rate > 10000 || x.Limit < 1 || x.Limit > 1000000 || len(x.Keys) > 64 || len(x.Model) > 96 || x.AI && (len(x.Keys) == 0 || !opsText(x.Model, 80)) {
			driveFail(c, "请检查 AI 地址、模型、密钥池与计费参数。更换地址时请重填密钥。")
			return
		}
		for _, key := range x.Keys {
			if !opsText(key, 1024) || strings.ContainsAny(key, "\r\n") {
				driveFail(c, "请检查密钥格式")
				return
			}
		}
		if x.Pay {
			if err := normalizePayment(&x); err != nil {
				driveFail(c, err.Error())
				return
			}
		}
		a, err := vault(true)
		if err != nil {
			driveFail(c, "无法写入密钥文件")
			return
		}
		data, _ := json.Marshal(x)
		e = opsStore(c).Put(c, "gateway", base64.StdEncoding.EncodeToString(a.Seal(nil, nil, data, []byte("OpenPDrive"))))
		if e != nil {
			driveResult(c, nil, e)
			return
		}
		g = x
	}
	n, token := len(g.Keys), g.Token != ""
	g.Token = ""
	g.Keys = []string{}
	_, items, e := opsStore(c).Wallet(c, 0)
	featured, err := opsStore(c).Lookup(c, "featured")
	if err != nil {
		driveResult(c, nil, err)
		return
	}
	driveResult(c, gin.H{"config": g, "keys": n, "token": token, "ledger": items, "version": constants.ProductVersion, "featured": featured}, e)
}
func DriveFeature(c *gin.Context) {
	var v struct{ Code string }
	if !opsInput(c, &v) {
		return
	}
	s := opsStore(c)
	if v.Code != "" {
		r, e := s.Room(c, v.Code)
		if e != nil || r.Price != 0 || r.Mode != "read" || r.Member != 0 || r.Owner != inventory.UserFromContext(c).ID {
			driveFail(c, "请使用你自己创建的免费公开只读链接")
			return
		}
	}
	driveResult(c, nil, s.Put(c, "featured", v.Code))
}
func DriveAdjust(c *gin.Context) {
	var v struct {
		Email, Reason, Request string
		Delta                  int64
	}
	if !opsInput(c, &v) {
		return
	}
	if v.Delta == 0 || v.Delta > 10000000 || v.Delta < -10000000 || !opsText(v.Reason, 100) || !opsText(v.Request, 60) {
		driveFail(c, "请检查调整积分和原因")
		return
	}
	u, e := dependency.FromContext(c).UserClient().GetByEmail(c, strings.TrimSpace(v.Email))
	if e != nil {
		driveFail(c, "未找到该用户")
		return
	}
	actor := inventory.UserFromContext(c).ID
	e = opsStore(c).Credit(c, u.ID, fmt.Sprintf("admin/%d/%s", actor, v.Request), fmt.Sprintf("管理员 #%d · %s", actor, v.Reason), v.Delta, false)
	driveResult(c, nil, e)
}
func DriveWallet(c *gin.Context) {
	s := opsStore(c)
	uid := inventory.UserFromContext(c).ID
	g, e := config(c)
	if e != nil {
		driveResult(c, nil, e)
		return
	}
	if e = s.RecoverHolds(c, uid); e != nil {
		driveResult(c, nil, e)
		return
	}
	b, entries, e := s.Wallet(c, uid)
	driveResult(c, gin.H{"balance": b, "ledger": entries, "ai": g.AI, "rate": g.Rate, "limit": g.Limit, "model": g.Model, "pay": g.Pay, "cents": g.Cents, "points": g.Points}, e)
}
func DriveCharge(c *gin.Context) {
	g, e := config(c)
	if e != nil || !g.Pay {
		driveFail(c, "充值暂未开放")
		return
	}
	if err := normalizePayment(&g); err != nil {
		driveFail(c, "请联系管理员检查爱发电方案配置")
		return
	}
	code := "OPD" + driveID()
	link, err := g.checkout(code)
	if err != nil {
		driveFail(c, err.Error())
		return
	}
	e = opsStore(c).StartCharge(c, operations.Charge{UID: inventory.UserFromContext(c).ID, Code: code, Plan: g.Plan, Cents: g.Cents, Points: g.Points})
	driveResult(c, gin.H{"code": code, "url": link, "points": g.Points, "cents": g.Cents}, e)
}

var gatewayHTTP = &http.Client{Timeout: 45 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func upstream(ctx context.Context, endpoint, key string, in, out any) error {
	b, e := json.Marshal(in)
	if e != nil {
		return e
	}
	req, e := http.NewRequestWithContext(ctx, "POST", endpoint, bytes.NewReader(b))
	if e != nil {
		return e
	}
	req.Header.Set("Content-Type", "application/json")
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	res, e := gatewayHTTP.Do(req)
	if e != nil {
		return e
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return operations.ErrConflict
	}
	return json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(out)
}

type afdOrder struct {
	Trade  string `json:"out_trade_no"`
	Plan   string `json:"plan_id"`
	Amount string `json:"total_amount"`
	Status int
	Remark string
}

func afdSign(token, params string, ts int64, creator string) string {
	return fmt.Sprintf("%x", md5.Sum([]byte(fmt.Sprintf("%sparams%sts%duser_id%s", token, params, ts, creator))))
}

var validTrade = regexp.MustCompile("^[0-9]{8,64}$")
var validAmount = regexp.MustCompile("^[0-9]{1,8}[.][0-9]{2}$")
var validCode = regexp.MustCompile("^OPD[a-f0-9]{32}$")
var afdSlots = make(chan struct{}, 5)

func verifyCharge(c *gin.Context, trade string, uid int) error {
	if !validTrade.MatchString(trade) {
		return operations.ErrConflict
	}
	select {
	case afdSlots <- struct{}{}:
		defer func() { <-afdSlots }()
	default:
		return operations.ErrConflict
	}
	g, e := config(c)
	if e != nil || !g.Pay {
		return operations.ErrConflict
	}
	params := fmt.Sprintf(`{"out_trade_no":"%s","page":1}`, trade)
	ts := time.Now().Unix()
	var result struct {
		EC   int
		Data struct{ List []afdOrder }
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 12*time.Second)
	defer cancel()
	e = upstream(ctx, "https://afdian.com/api/open/query-order", "", gin.H{"params": params, "ts": ts, "user_id": g.Creator, "sign": afdSign(g.Token, params, ts, g.Creator)}, &result)
	if e != nil || result.EC != 200 || len(result.Data.List) != 1 {
		return operations.ErrConflict
	}
	order := result.Data.List[0]
	code := strings.TrimSpace(order.Remark)
	if order.Trade != trade || order.Status != 2 || !validCode.MatchString(code) || !validAmount.MatchString(order.Amount) {
		return operations.ErrConflict
	}
	cents, _ := strconv.ParseInt(strings.ReplaceAll(order.Amount, ".", ""), 10, 64)
	if cents <= 0 {
		return operations.ErrConflict
	}
	return opsStore(c).FinishCharge(c, uid, code, order.Plan, trade, cents)
}
func DriveVerify(c *gin.Context) {
	var v struct{ Trade string }
	if !opsInput(c, &v) {
		return
	}
	if verifyCharge(c, v.Trade, inventory.UserFromContext(c).ID) != nil {
		driveFail(c, "未匹配到你的已付款订单，请核对订单号、方案、金额和留言")
		return
	}
	driveResult(c, true, nil)
}
func DriveWebhook(c *gin.Context) {
	var v struct {
		Data struct {
			Type  string
			Order afdOrder
		}
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 64<<10)
	if c.ShouldBindJSON(&v) != nil || v.Data.Type != "order" {
		c.JSON(400, gin.H{"ec": 400})
		return
	}
	if !validCode.MatchString(strings.TrimSpace(v.Data.Order.Remark)) {
		c.JSON(200, gin.H{"ec": 200})
		return
	}
	if verifyCharge(c, v.Data.Order.Trade, 0) != nil {
		c.JSON(200, gin.H{"ec": 500})
		return
	}
	c.JSON(200, gin.H{"ec": 200})
}

var poolCursor atomic.Uint64

type aiResult struct {
	Answer       string
	Cost, Tokens int64
	Model        string
}
type completion struct {
	Choices []struct{ Message struct{ Content string } }
	Usage   struct {
		Total int64 `json:"total_tokens"`
	}
}

func aiCall(c *gin.Context, prompt, task string, parse func(string) error) (aiResult, error) {
	var out aiResult
	g, e := config(c)
	if e != nil || !g.AI || len(g.Keys) == 0 {
		return out, errors.New("AI 网关尚未启用")
	}
	uid := inventory.UserFromContext(c).ID
	s := opsStore(c)
	ref := "ai/" + driveID()
	if e = s.RecoverHolds(c, uid); e != nil {
		return out, errors.New("积分暂不可用")
	}
	if e = s.Credit(c, uid, ref, task+" · 等待结算", -g.Limit, true); e != nil {
		if errors.Is(e, operations.ErrFunds) {
			return out, fmt.Errorf("余额不足，本次需预留 %d 积分", g.Limit)
		}
		return out, errors.New("未能预留积分")
	}
	settled := false
	defer func() {
		if !settled {
			_ = s.Settle(context.Background(), ref, task+" · 失败已解冻", 0)
		}
	}()
	start := int(poolCursor.Add(1)-1) % len(g.Keys)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 75*time.Second)
	defer cancel()
	for i := 0; i < min(len(g.Keys), 3); i++ {
		var result completion
		e = upstream(ctx, g.Base+"/chat/completions", g.Keys[(start+i)%len(g.Keys)], gin.H{"model": g.Model, "messages": []gin.H{{"role": "user", "content": prompt}}, "max_tokens": 2048, "stream": false}, &result)
		if e != nil || len(result.Choices) == 0 {
			continue
		}
		answer := strings.TrimSpace(result.Choices[0].Message.Content)
		tokens := result.Usage.Total
		if answer == "" || tokens <= 0 || tokens > 10000000 || parse != nil && parse(answer) != nil {
			break
		}
		cost := min(g.Limit, (tokens*g.Rate+999)/1000)
		e = s.Settle(context.Background(), ref, fmt.Sprintf("%s · %s · %d tokens", task, g.Model, tokens), cost)
		if e != nil {
			return out, errors.New("积分结算异常，请检查流水")
		}
		settled = true
		return aiResult{answer, cost, tokens, g.Model}, nil
	}
	return out, errors.New("上游不可用、返回格式异常或缺少用量，本次不扣积分")
}
