package email

import (
	"github.com/cloudreve/Cloudreve/v4/ent"
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/cloudreve/Cloudreve/v4/pkg/setting"
	"github.com/stretchr/testify/require"
	"testing"
)

func TestNoticeTemplates(t *testing.T) {
	for _, k := range []string{"mail_receipt_template", "mail_exceed_quota_template"} {
		require.NoError(t, ValidateNotice(k, inventory.DefaultSettings[k]))
	}
	require.Error(t, ValidateNotice("mail_receipt_template", `[{"language":"en","title":"bad","body":"{{.Unknown}}"}]`))
	ctx := &CommonContext{SiteBasic: &setting.SiteBasic{}, Logo: &setting.Logo{}, SiteUrl: "https://example.test/"}
	title, body, e := renderNotice(setting.EmailTemplate{Title: "Order {{ .OrderID }}", Body: "{{.Product}} {{.Amount}} {{.Url}}"}, ctx, &ent.User{}, operations.Notice{Kind: "receipt", Ref: "9", Product: "<tag>", Amount: "80 积分"})
	require.NoError(t, e)
	require.Equal(t, "Order 9", title)
	require.Contains(t, body, "&lt;tag&gt; 80 积分 https://example.test/settings?tab=orders")
}
