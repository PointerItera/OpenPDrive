import { FeedbackOutlined, ForumOutlined, OpenInNewRounded } from "@mui/icons-material";
import { Button, Stack } from "@mui/material";
import { useTranslation } from "react-i18next";
import { useAppSelector } from "../../../redux/hooks.ts";

export function isAppLink(value?: string): value is string {
  if (!value || !/^https?:\/\/[^/\\\s?#]/i.test(value.trim()) || /[\\\s]/.test(value.trim())) return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

export default function AppLinks() {
  const { t } = useTranslation("application");
  const config = useAppSelector((state) => state.siteConfig.app.config);
  const links = [
    { href: config.app_feedback, label: t("setting.appFeedback"), icon: <FeedbackOutlined /> },
    { href: config.app_forum, label: t("setting.appForum"), icon: <ForumOutlined /> },
  ];
  if (!links.some(({ href }) => isAppLink(href))) return null;
  return (
    <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
      {links.map(({ href, label, icon }) =>
        isAppLink(href) ? (
          <Button
            key={label}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            startIcon={icon}
            endIcon={<OpenInNewRounded />}
            size="small"
            variant="outlined"
          >
            {label}
          </Button>
        ) : null,
      )}
    </Stack>
  );
}
