import { useState } from "react";
import { Alert, Box, Button, Container, Divider, Paper, Stack, Typography } from "@mui/material";
import { OpenInNewRounded, RefreshRounded } from "@mui/icons-material";
import PageTitle from "../../router/PageTitle";
import PageContainer from "../Pages/PageContainer";
import { useLoad, Wait } from "../Drive/Shared";
import sky from "../Pages/Cloud/sky.webp";
import dusk from "../Pages/Cloud/dusk.webp";
import plane from "../Pages/Cloud/flight.svg";

type SystemInfo = {
  version: string;
  os: string;
  arch: string;
  backend: string;
  database: string;
  custom: boolean;
  container: boolean;
  outstanding: number;
};
const releaseBase = "https://github.com/PointerItera/OpenPDrive/releases";
function compare(latest: string, current: string) {
  const a = latest.split(".").map(Number),
    b = current.split("-")[0].split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return current.includes("-") ? 1 : 0;
}
export function UpdateCenter() {
  const data = useLoad<SystemInfo>("/admin/drive/system");
  const [busy, setBusy] = useState(false),
    [latest, setLatest] = useState(""),
    [error, setError] = useState(false);
  const info = data.value;
  async function check() {
    setBusy(true);
    setError(false);
    setLatest("");
    const ctrl = new AbortController(),
      timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const response = await fetch("https://api.github.com/repos/PointerItera/OpenPDrive/releases/latest", {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        cache: "no-store",
        signal: ctrl.signal,
      });
      if (!response.ok) throw Error();
      const release = await response.json();
      if (
        release.draft ||
        release.prerelease ||
        typeof release.tag_name !== "string" ||
        !/^v?\d+\.\d+\.\d+$/.test(release.tag_name)
      )
        throw Error();
      setLatest(release.tag_name.replace(/^v/, ""));
    } catch {
      setError(true);
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }
  if (!info) return <Wait state={data} />;
  const status = latest && compare(latest, info.version);
  return (
    <PageContainer>
      <PageTitle title="系统更新" />
      <Container maxWidth="md" sx={{ pb: 5 }}>
        <Stack gap={2.5}>
          <Typography variant="h5" fontWeight={600}>
            系统更新
          </Typography>
          <Box
            sx={(t) => ({
              borderRadius: "18px",
              position: "relative",
              overflow: "hidden",
              p: { xs: 2.5, sm: 4 },
              color: t.palette.mode === "dark" ? "#f2f6ff" : "#142e54",
              backgroundImage: 'url("' + (t.palette.mode === "dark" ? dusk : sky) + '")',
              backgroundSize: "100% 100%",
            })}
          >
            <Box
              component="img"
              src={plane}
              alt=""
              sx={{
                position: "absolute",
                right: "-4%",
                top: 0,
                width: "49%",
                height: "100%",
                objectFit: "contain",
                pointerEvents: "none",
                display: { xs: "none", sm: "block" },
              }}
            />
            <Stack spacing={1.5} alignItems="flex-start">
              <Typography variant="body2">OpenPDrive · {info.version.includes("-") ? "开发版" : "稳定版"}</Typography>
              <Typography variant="h5" fontWeight={600}>
                当前版本 {info.version}
              </Typography>
              <Button variant="contained" startIcon={<RefreshRounded />} onClick={check} disabled={busy}>
                {busy ? "正在检查…" : "检查稳定版"}
              </Button>
            </Stack>
          </Box>
          {latest && (
            <Alert severity="info">
              {Number(status) > 0
                ? "可用稳定版 " + latest
                : Number(status) < 0
                  ? "当前版本高于已发布的稳定版 " + latest + "，无需降级。"
                  : "已是最新稳定版。"}
            </Alert>
          )}
          {error && <Alert severity="warning">暂时无法获取稳定版，请稍后重试或手动查看发布记录。</Alert>}
          <Paper variant="outlined" sx={{ borderRadius: "16px", p: 2.5 }}>
            <Typography variant="h6" fontSize={17} fontWeight={600} mb={1}>
              当前环境
            </Typography>
            <Stack divider={<Divider />}>
              {[
                [
                  "运行平台",
                  (({ windows: "Windows", darwin: "macOS", linux: "Linux" } as Record<string, string>)[info.os] ||
                    info.os) +
                    " / " +
                    info.arch +
                    (info.container ? " · Docker" : ""),
                ],
                ["内核版本", "Cloudreve " + info.backend],
                ["数据库", info.database || "SQLite"],
                ["前端资源", info.custom ? "自定义静态目录" : "程序内置"],
                ["待处理订单", String(info.outstanding)],
              ].map(([k, v]) => (
                <Stack key={k} direction="row" justifyContent="space-between" gap={1} py={1.4}>
                  <Typography variant="body2">{k}</Typography>
                  <Typography color="text.secondary" variant="body2">
                    {v}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </Paper>
          {info.custom && (
            <Alert severity="warning">检测到 data/statics 覆盖目录。升级时请核对前端版本，避免继续加载旧页面。</Alert>
          )}
          <Typography variant="body2" color="text.secondary">
            升级前请备份数据库、data 目录和 openpdrive.key，并核对待处理订单。检查版本只会在点击时向 GitHub
            查询公开发布记录，当前开发版不自动替换程序。
          </Typography>
          <Button
            component="a"
            sx={{ alignSelf: "start" }}
            href={releaseBase}
            target="_blank"
            rel="noopener noreferrer"
            endIcon={<OpenInNewRounded />}
          >
            查看发布记录
          </Button>
        </Stack>
      </Container>
    </PageContainer>
  );
}
