import { ArrowForwardRounded, ChevronRightRounded } from "@mui/icons-material";
import { alpha, Box, Button, ButtonBase, Container, Skeleton, Stack, Typography } from "@mui/material";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getFileList } from "../../../api/api.ts";
import { FileResponse, FileType } from "../../../api/explorer.ts";
import { defaultPath } from "../../../hooks/useNavigation.tsx";
import { useAppDispatch } from "../../../redux/hooks.ts";
import { navigateToPath } from "../../../redux/thunks/filemanager.ts";
import { loadSiteConfig } from "../../../redux/thunks/site.ts";
import SessionManager from "../../../session";
import { sizeToString } from "../../../util";
import { timeZone } from "../../../util/datetime.ts";
import FileTypeIcon from "../../FileManager/Explorer/FileTypeIcon.tsx";
import { CloudPage, Composer, Suggestions } from "./CloudShared.tsx";

function MyFiles() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [files, setFiles] = useState<FileResponse[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.all([dispatch(getFileList({ uri: defaultPath, page_size: 20 })), dispatch(loadSiteConfig("explorer"))])
      .then(([list]) => {
        if (active) setFiles(list.files?.slice(0, 6) ?? []);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [dispatch, attempt]);

  const open = (file: FileResponse) => {
    if (file.type === FileType.folder) dispatch(navigateToPath(0, file.path, file));
    else navigate("/home?" + new URLSearchParams({ path: defaultPath, open: file.id }));
  };
  const date = new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric", timeZone });
  return (
    <Container maxWidth="md" sx={{ pt: 2, pb: 4 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" mb={1}>
        <Typography component="h2" variant="h6" fontWeight={600} fontSize={18}>
          我的文件
        </Typography>
        <Button size="small" component={Link} to="/home" endIcon={<ArrowForwardRounded />}>
          查看全部
        </Button>
      </Stack>
      {failed ? (
        <Typography variant="body2" color="text.secondary">
          暂时无法加载文件。
          <Button
            size="small"
            onClick={() => {
              setFailed(false);
              setAttempt((a) => a + 1);
            }}
          >
            重试
          </Button>
        </Typography>
      ) : !files ? (
        <Skeleton height={120} variant="rounded" />
      ) : files.length === 0 ? (
        <Typography color="text.secondary" variant="body2">
          这里还没有文件。
          <Button size="small" component={Link} to="/home">
            前往网盘上传
          </Button>
        </Typography>
      ) : (
        files.map((file) => (
          <ButtonBase
            key={file.id}
            onClick={() => open(file)}
            sx={{
              display: "flex",
              width: "100%",
              textAlign: "left",
              gap: 1.5,
              px: 1,
              py: 1.45,
              borderBottom: 1,
              borderColor: "divider",
              "&:hover, &:focus-visible": { bgcolor: "action.hover" },
            }}
          >
            <FileTypeIcon fontSize="small" name={file.name} fileType={file.type} />
            <Typography variant="body2" noWrap sx={{ flex: 1 }}>
              {file.name}
            </Typography>
            <Typography sx={{ display: { xs: "none", sm: "block" }, width: 94 }} color="text.secondary" variant="body2">
              {file.type === FileType.file ? sizeToString(file.size) : "文件夹"}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ width: 80, textAlign: "right" }}>
              {date.format(new Date(file.updated_at))}
            </Typography>
            <ChevronRightRounded color="disabled" fontSize="small" />
          </ButtonBase>
        ))
      )}
    </Container>
  );
}

function HeroArt() {
  return (
    <Box
      aria-hidden
      sx={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        color: "primary.main",
        opacity: (theme) => (theme.palette.mode === "dark" ? 0.5 : 1),
        background: (theme) =>
          "linear-gradient(180deg," + alpha(theme.palette.primary.main, 0.065) + ",transparent 95%)",
      }}
    >
      <svg width="100%" height="100%" viewBox="0 0 1200 430" preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id="sky" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".09" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="air">
            <stop stopColor="#23cbd1" stopOpacity="0" />
            <stop offset="1" stopColor="#23cbd1" stopOpacity=".13" />
          </linearGradient>
        </defs>
        <path fill="url(#sky)" d="M0 42C98 125 175 180 455 233L0 386Z" />
        <path fill="url(#sky)" d="M0 105C113 190 239 221 410 245L0 356Z" />
        <path fill="url(#air)" d="M888 210Q1124 130 1200 27V267Z" />
        <path fill="url(#sky)" d="M742 275Q1099 206 1200 102V390Z" />
        <path
          stroke="currentColor"
          strokeOpacity=".17"
          strokeWidth="1.5"
          strokeDasharray="5 7"
          d="M-18 143C67 173 152 179 160 139C172 86 95 112 143 150S392 137 519 79"
        />
        <path
          stroke="#22b7c6"
          strokeOpacity=".26"
          strokeWidth="1.5"
          strokeDasharray="5 7"
          d="M975 178Q1139 164 1215 61"
        />
      </svg>
    </Box>
  );
}

export function HomePage() {
  const user = SessionManager.currentLoginOrNull()?.user;
  const navigate = useNavigate();
  const ask = (question: string) => navigate("/ai", { state: { question } });
  return (
    <CloudPage title="首页">
      <Box sx={{ overflow: "auto", flex: 1 }}>
        <Box
          component="section"
          sx={{
            position: "relative",
            textAlign: "center",
            pt: user ? { xs: 4, sm: 5 } : { xs: 6, sm: "12vh" },
            pb: { xs: 3, sm: 5 },
          }}
        >
          <HeroArt />
          <Container sx={{ position: "relative", maxWidth: "740px", mx: "auto" }} maxWidth={false}>
            <Stack direction="row" alignItems="center" justifyContent="center" gap={1.25} mb={1.25}>
              <Typography
                component="h1"
                fontSize={user ? { xs: 27, sm: 36 } : { xs: 24, sm: 42 }}
                fontWeight={700}
                sx={{ overflowWrap: "anywhere", lineHeight: 1.3 }}
              >
                {user ? "你好，" + user.nickname : "让文件回答你的问题"}
              </Typography>
            </Stack>
            <Typography variant="body1" color="text.secondary" sx={{ fontSize: { xs: 14, sm: 16 }, mb: 3 }}>
              用指向 AI 总结文档、对比版本，或从会议纪要中提取待办。
            </Typography>
            <Composer ask={ask} />
            <Box mt={2}>
              {user ? (
                <Stack direction="row" flexWrap="wrap" gap={1} justifyContent="center">
                  <Button variant="outlined" size="small" onClick={() => ask("请为我总结这份资料。")}>
                    总结文档
                  </Button>
                  <Button variant="outlined" size="small" component={Link} to="/drive?tab=1">
                    AI 智能整理
                  </Button>
                  <Button variant="outlined" size="small" component={Link} to="/drive">
                    收集文件
                  </Button>
                </Stack>
              ) : (
                <Suggestions ask={ask} />
              )}
            </Box>
          </Container>
        </Box>
        {user ? (
          <MyFiles />
        ) : (
          <Stack direction="column" alignItems="center" gap={1.5} sx={{ pb: 4, px: 2, textAlign: "center" }}>
            <Typography variant="body2" color="text.secondary">
              示例问答使用预设回答。登录后可管理和分享你的文件。
            </Typography>
            <Button variant="contained" size="large" component={Link} endIcon={<ArrowForwardRounded />} to="/session">
              登录指向云盘
            </Button>
          </Stack>
        )}
        <Typography color="text.secondary" variant="caption" display="block" align="center" sx={{ pb: 2 }}>
          OpenPDrive-1.0.0（Powered by Cloudreve）
        </Typography>
      </Box>
    </CloudPage>
  );
}
