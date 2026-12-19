import { OpenInNew, Refresh } from "@mui/icons-material";
import { Alert, Box, Button, CircularProgress, Divider, IconButton, Tooltip, Typography } from "@mui/material";
import { useEffect, useState } from "react";
import Markdown from "../../Announcements/Markdown";

const repository = "PointerItera/OpenPDrive";
const file = "ANNOUNCEMENTS.md";
const source = `https://github.com/${repository}/blob/main/${file}`;
const endpoints = [
  `https://raw.githubusercontent.com/${repository}/main/${file}`,
  `https://api.github.com/repos/${repository}/contents/${file}?ref=main`,
];

async function loadNotice(signal: AbortSignal) {
  for (const url of endpoints) {
    if (signal.aborted) return;
    const request = new AbortController();
    const cancel = () => request.abort();
    const timer = window.setTimeout(cancel, 6000);
    signal.addEventListener("abort", cancel);
    try {
      const response = await fetch(url, {
        signal: request.signal,
        headers: { Accept: "application/vnd.github.raw+json" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-cache",
        redirect: "error",
      });
      if (!response.ok || response.headers.get("content-type")?.includes("text/html")) continue;
      const body = (await response.text()).trim();
      if (body && body.length <= 65536) return body;
    } catch {
      // The raw file and the repository API can have different network availability.
    } finally {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    }
  }
}

export default function ProjectNotice() {
  const [body, setBody] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    loadNotice(controller.signal).then((value) => {
      if (controller.signal.aborted) return;
      if (value) setBody(value);
      setFailed(!value);
      setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);

  return (
    <>
      <Box display="flex" alignItems="center" gap={1}>
        <Typography variant="subtitle1" fontWeight={500} sx={{ flexGrow: 1 }}>
          项目公告
        </Typography>
        <Button size="small" endIcon={<OpenInNew />} href={source} target="_blank" rel="noopener noreferrer">
          GitHub
        </Button>
        <Tooltip title="刷新项目公告">
          <span>
            <IconButton
              size="small"
              aria-label="刷新项目公告"
              disabled={loading}
              onClick={() => setRevision((n) => n + 1)}
            >
              {loading ? <CircularProgress size={18} /> : <Refresh fontSize="small" />}
            </IconButton>
          </span>
        </Tooltip>
      </Box>
      <Divider sx={{ mb: 2, mt: 1 }} />
      {failed && (
        <Alert severity="info">
          {body ? "刷新失败，仍显示上次加载的公告。" : "暂时无法加载项目公告，可在 GitHub 查看。"}
        </Alert>
      )}
      {body && <Markdown body={body} />}
    </>
  );
}
