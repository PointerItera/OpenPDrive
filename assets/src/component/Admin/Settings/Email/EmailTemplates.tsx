import { ExpandMoreRounded } from "@mui/icons-material";
import { Box, Typography, Switch, FormControlLabel } from "@mui/material";
import AccordionDetails from "@mui/material/AccordionDetails";
import React, { useContext } from "react";
import { useTranslation } from "react-i18next";
import SettingForm from "../../../Pages/Setting/SettingForm.tsx";
import { MagicVar } from "../../Common/MagicVarDialog.tsx";
import { SettingContext } from "../SettingWrapper.tsx";
import { SettingSection, SettingSectionContent } from "../Settings.tsx";
import { AccordionSummary, StyledAccordion } from "../UserSession/SSOSettings.tsx";
import EmailTemplateEditor from "./EmailTemplateEditor.tsx";
const commonMagicVars: MagicVar[] = [
  {
    value: "settings.mainTitle",
    name: "{{ .CommonContext.SiteBasic.Name }}",
    example: "Cloudreve",
  },
  {
    value: "settings.siteDescription",
    name: "{{ .CommonContext.SiteBasic.Description }}",
    example: "Another Cloudreve instance",
  },
  {
    value: "settings.siteID",
    name: "{{ .CommonContext.SiteBasic.ID }}",
    example: "123e4567-e89b-12d3-a456-426614174000",
  },
  {
    value: "settings.logo",
    name: "{{ .CommonContext.Logo.Normal }}",
    example: "https://cloudreve.org/logo.svg",
  },
  {
    value: "settings.logo",
    name: "{{ .CommonContext.Logo.Light }}",
    example: "https://cloudreve.org/logo_light.svg",
  },
  {
    value: "settings.siteURL",
    name: "{{ .CommonContext.SiteUrl }}",
    example: "https://cloudreve.org",
  },
];

const userMagicVars: MagicVar[] = [
  {
    value: "policy.magicVar.uid",
    name: "{{ .User.ID }}",
    example: "2534",
  },
  {
    value: "application:login.email",
    name: "{{ .User.Email }}",
    example: "example@cloudreve.org",
  },
  {
    value: "application:setting.nickname",
    name: "{{ .User.Nick }}",
    example: "Aaron Liu",
  },
  {
    value: "user.usedStorage",
    name: "{{ .User.Storage }}",
    example: "123221000",
  },
];

const EmailTemplates: React.FC = () => {
  const { t } = useTranslation("dashboard");
  const { setSettings, values } = useContext(SettingContext);

  // Template setting keys
  const templateSettings = [
    {
      key: "mail_receipt_template",
      title: "receiptEmailTemplate",
      description: "receiptEmailTemplateDes",
      enabled: "mail_receipt_enabled",
      magicVars: [
        ...commonMagicVars,
        ...userMagicVars,
        { name: "{{ .OrderID }}", value: "订单号", example: "1024" },
        { name: "{{ .Product }}", value: "商品", example: "存储配额 20 GB" },
        { name: "{{ .Amount }}", value: "实付", example: "100 积分" },
        { name: "{{ .Url }}", value: "订单或钱包链接", example: "https://example.com/settings?tab=orders" },
      ],
    },
    {
      key: "mail_activation_template",
      title: "activationEmailTemplate",
      description: "activationEmailTemplateDes",
      magicVars: [
        ...commonMagicVars,
        ...userMagicVars,
        {
          value: "settings.activateUrl",
          name: "{{ .Url }}",
          example: "https://cloudreve.org/activate",
        },
      ],
    },
    {
      key: "mail_exceed_quota_template",
      title: "quotaExceededEmailTemplate",
      description: "quotaExceededEmailTemplateDes",
      enabled: "mail_exceed_quota_enabled",
      magicVars: [
        ...commonMagicVars,
        ...userMagicVars,
        { name: "{{ .Used }}", value: "已用空间", example: "12 GB" },
        { name: "{{ .Total }}", value: "总配额", example: "10 GB" },
        { name: "{{ .Url }}", value: "扩容链接", example: "https://example.com/quota" },
      ],
    },
    {
      key: "mail_reset_template",
      title: "resetPasswordEmailTemplate",
      description: "resetPasswordEmailTemplateDes",
      magicVars: [
        ...commonMagicVars,
        ...userMagicVars,
        {
          value: "settings.resetUrl",
          name: "{{ .Url }}",
          example: "https://cloudreve.org/reset",
        },
      ],
    },
  ];

  return (
    <SettingSection>
      <Typography variant="h6" gutterBottom>
        {t("settings.emailTemplates")}
      </Typography>
      <SettingSectionContent>
        <Box>
          {templateSettings.map((template) => (
            <StyledAccordion disableGutters key={template.key} TransitionProps={{ unmountOnExit: true }}>
              <AccordionSummary expandIcon={<ExpandMoreRounded />}>
                <Typography>{t("settings." + template.title)}</Typography>
              </AccordionSummary>
              <AccordionDetails sx={{ display: "block" }}>
                <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
                  {t("settings." + template.description)}{" "}
                </Typography>
                {template.enabled && (
                  <FormControlLabel
                    control={
                      <Switch
                        checked={values[template.enabled] === "1"}
                        onChange={(_, checked) => setSettings({ [template.enabled!]: checked ? "1" : "0" })}
                      />
                    }
                    label="启用邮件通知"
                  />
                )}
                <SettingForm noContainer lgWidth={12}>
                  <Box sx={{ width: "100%" }}>
                    <EmailTemplateEditor
                      magicVars={template.magicVars || []}
                      value={values[template.key] || "[]"}
                      onChange={(value) => setSettings({ [template.key]: value })}
                      templateType={template.key}
                    />
                  </Box>
                </SettingForm>
              </AccordionDetails>
            </StyledAccordion>
          ))}
        </Box>
      </SettingSectionContent>
    </SettingSection>
  );
};

export default EmailTemplates;
