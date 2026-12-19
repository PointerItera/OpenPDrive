package controllers

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"image/png"
	"net/url"
	"strings"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
)

type aiLine struct {
	ID, Base, Model string
	Keys            []string
	Disabled        bool
	KeyCount        int
}

type assistantStyle struct {
	Enabled        bool
	Icon, Greeting string
}

func (v assistantStyle) validate() error {
	if v.Greeting != "" && !opsText(v.Greeting, 30) {
		return errors.New("悬浮窗提示需在 30 字以内")
	}
	switch v.Icon {
	case "", "spark", "cloud", "bot":
		return nil
	}
	const prefix = "data:image/png;base64,"
	invalid := errors.New("请使用不超过 24 KB、边长不超过 128 像素的 PNG 头像")
	if !strings.HasPrefix(v.Icon, prefix) {
		return invalid
	}
	data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(v.Icon, prefix))
	if err != nil || len(data) > 24<<10 {
		return invalid
	}
	info, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || info.Width > 128 || info.Height > 128 {
		return invalid
	}
	if _, err = png.Decode(bytes.NewReader(data)); err != nil {
		return invalid
	}
	return nil
}

func (l *aiLine) prepare(old aiLine, required bool) error {
	l.Base = strings.TrimRight(strings.TrimSpace(l.Base), "/")
	l.Model = strings.TrimSpace(l.Model)
	l.KeyCount = 0
	if l.Base == old.Base && len(l.Keys) == 0 {
		l.Keys = old.Keys
	}
	u, err := url.Parse(l.Base)
	if err != nil || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.Hostname() == "" ||
		(u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1"))) {
		return errors.New("请填写 HTTPS 地址或本机回环地址，不含凭据、查询参数或片段")
	}
	if len(l.Base) > 1024 || len(l.Model) > 96 || len(l.Keys) > 64 || required && (!opsText(l.Model, 80) || len(l.Keys) == 0) {
		return errors.New("请检查模型和密钥池，更换地址时请重填密钥")
	}
	for i, k := range l.Keys {
		if !opsText(k, 1024) || strings.ContainsAny(k, "\r\n") {
			return errors.New("请检查密钥格式")
		}
		l.Keys[i] = strings.TrimSpace(k)
	}
	return nil
}

func (g gateway) primary() aiLine { return aiLine{Base: g.Base, Model: g.Model, Keys: g.Keys} }

func (g *gateway) prepareAI(old gateway) error {
	if g.Rate < 1 || g.Rate > 10000 || g.Limit < 1 || g.Limit > 1000000 {
		return errors.New("请检查积分费率和单次上限")
	}
	if len(g.Backups) > 5 {
		return errors.New("最多添加 5 条备用线路")
	}
	primary := g.primary()
	if err := primary.prepare(old.primary(), g.AI); err != nil {
		return fmt.Errorf("主线路 · %w", err)
	}
	g.Base, g.Model, g.Keys = primary.Base, primary.Model, primary.Keys
	saved := map[string]aiLine{}
	for _, l := range old.Backups {
		saved[l.ID] = l
	}
	for i := range g.Backups {
		l := &g.Backups[i]
		prev, ok := saved[l.ID]
		if l.ID == "" {
			l.ID = driveID()
		} else if !ok {
			return errors.New("备用线路已变更，请刷新配置")
		} else {
			delete(saved, l.ID)
		}
		if err := l.prepare(prev, !l.Disabled); err != nil {
			return fmt.Errorf("备用线路 %d · %w", i+1, err)
		}
	}
	g.Assistant.Greeting = strings.TrimSpace(g.Assistant.Greeting)
	return g.Assistant.validate()
}

func (g *gateway) redact() {
	g.Keys = []string{}
	g.Token = ""
	for i := range g.Backups {
		l := &g.Backups[i]
		l.KeyCount = len(l.Keys)
		l.Keys = []string{}
	}
}

func (g gateway) lines() []aiLine {
	lines := []aiLine{g.primary()}
	for _, b := range g.Backups {
		if !b.Disabled && len(b.Keys) > 0 {
			lines = append(lines, b)
		}
	}
	return lines
}

// Only appearance and availability are exposed on the signed-in user's pages.
func DriveAssistant(c *gin.Context) {
	g, err := config(c)
	if err != nil || !g.AI || !g.Assistant.Enabled {
		driveResult(c, assistantStyle{}, nil)
		return
	}
	driveResult(c, g.Assistant, nil)
}

var poolCursor atomic.Uint64

// Give each provider a chance before retrying additional keys. All attempts share
// the same deadline and the caller's single points reservation.
func (g gateway) complete(ctx context.Context, prompt string, parse func(string) error) (aiResult, error) {
	lines := g.lines()
	start := poolCursor.Add(1) - 1
	for round := 0; round < 3; round++ {
		for i, line := range lines {
			if round >= len(line.Keys) {
				continue
			}
			if ctx.Err() != nil {
				return aiResult{}, ctx.Err()
			}
			attempt := ctx
			cancel := func() {}
			if round == 0 && len(lines) > 1 {
				if deadline, ok := ctx.Deadline(); ok {
					budget := time.Until(deadline) / time.Duration(len(lines)-i)
					attempt, cancel = context.WithTimeout(ctx, budget)
				}
			}
			key := line.Keys[(start+uint64(round))%uint64(len(line.Keys))]
			var result completion
			err := upstream(attempt, line.Base+"/chat/completions", key, gin.H{
				"model": line.Model, "messages": []gin.H{{"role": "user", "content": prompt}}, "max_tokens": 2048, "stream": false,
			}, &result)
			cancel()
			if err != nil || len(result.Choices) == 0 {
				continue
			}
			answer := strings.TrimSpace(result.Choices[0].Message.Content)
			tokens := result.Usage.Total
			if answer == "" || tokens <= 0 || tokens > 10000000 || parse != nil && parse(answer) != nil {
				continue
			}
			return aiResult{answer, min(g.Limit, (tokens*g.Rate+999)/1000), tokens, line.Model}, nil
		}
	}
	return aiResult{}, errors.New("上游不可用、返回格式异常或缺少用量，本次不扣积分")
}
