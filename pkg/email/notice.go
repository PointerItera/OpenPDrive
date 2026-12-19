package email

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/cloudreve/Cloudreve/v4/ent"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/cloudreve/Cloudreve/v4/pkg/setting"
	"html/template"
	"strings"
)

func IsNoticeSetting(k string) bool {
	switch k {
	case "mail_receipt_template", "mail_receipt_enabled", "mail_exceed_quota_template", "mail_exceed_quota_enabled":
		return true
	}
	return false
}
func ValidateNotice(k, raw string) error {
	if strings.HasSuffix(k, "_enabled") {
		if raw != "1" && raw != "0" {
			return errors.New("invalid switch")
		}
		return nil
	}
	var ts []setting.EmailTemplate
	if err := json.Unmarshal([]byte(raw), &ts); err != nil || len(ts) == 0 {
		return errors.New("empty mail template")
	}
	for _, t := range ts {
		if t.Language == "" || strings.TrimSpace(t.Title) == "" || strings.TrimSpace(t.Body) == "" {
			return errors.New("incomplete mail template")
		}
		ctx := &CommonContext{SiteBasic: &setting.SiteBasic{}, Logo: &setting.Logo{}}
		kind := strings.TrimSuffix(strings.TrimPrefix(k, "mail_"), "_template")
		if _, _, e := renderNotice(t, ctx, &ent.User{}, operations.Notice{Kind: kind}); e != nil {
			return e
		}
	}
	return nil
}
func RenderNotice(ctx context.Context, settings setting.Provider, raw string, u *ent.User, n operations.Notice) (string, string, error) {
	var ts []setting.EmailTemplate
	if err := json.Unmarshal([]byte(raw), &ts); err != nil || len(ts) == 0 {
		return "", "", errors.New("missing notice template")
	}
	t := ts[0]
	if u.Settings != nil {
		t = selectTemplate(ts, u)
	}
	return renderNotice(t, commonContext(ctx, settings), u, n)
}

func renderNotice(t setting.EmailTemplate, c *CommonContext, u *ent.User, n operations.Notice) (string, string, error) {
	data := map[string]any{"CommonContext": c.templateData(), "User": map[string]any{"ID": u.ID, "Nick": u.Nick, "Email": u.Email, "Storage": u.Storage}}
	path := "/settings?tab=orders"
	if n.Kind == "receipt" {
		data["OrderID"], data["Product"], data["Amount"] = strings.TrimPrefix(n.Ref, "afdian/"), n.Product, n.Amount
		if strings.HasPrefix(n.Ref, "afdian/") {
			path = "/wallet"
		}
	} else {
		path = "/quota"
		data["Used"], data["Total"] = fmt.Sprintf("%.2f GB", float64(n.Used)/(1<<30)), fmt.Sprintf("%.2f GB", float64(n.Total)/(1<<30))
	}
	data["Url"] = strings.TrimRight(c.SiteUrl, "/") + path
	parse := func(src string) (string, error) {
		tmpl, e := template.New("notice").Option("missingkey=error").Parse(src)
		if e != nil {
			return "", e
		}
		var b strings.Builder
		e = tmpl.Execute(&b, data)
		return b.String(), e
	}
	title, e := parse(t.Title)
	if e != nil {
		return "", "", e
	}
	if strings.ContainsAny(title, "\r\n") {
		return "", "", errors.New("invalid subject")
	}
	body, e := parse(t.Body)
	return title, body, e
}
