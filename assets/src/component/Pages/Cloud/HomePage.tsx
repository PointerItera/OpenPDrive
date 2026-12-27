import {
  ArrowForwardRounded,
  ArrowUpwardRounded,
  AutoAwesomeRounded,
  ChecklistRounded,
  ChevronRightRounded,
  DescriptionOutlined,
  DriveFileMoveOutlined,
  GridViewRounded,
  ListRounded,
  PinDropOutlined,
} from "@mui/icons-material";
import {
  alpha,
  Box,
  Button,
  ButtonBase,
  Container,
  IconButton,
  InputBase,
  Skeleton,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getFileList } from "../../../api/api";
import { FileResponse, FileType, Metadata } from "../../../api/explorer";
import { defaultPath } from "../../../hooks/useNavigation";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import { navigateToPath } from "../../../redux/thunks/filemanager";
import { loadSiteConfig } from "../../../redux/thunks/site";
import SessionManager from "../../../session";
import { sizeToString } from "../../../util";
import { timeZone } from "../../../util/datetime";
import FileIcon from "../../FileManager/Explorer/FileIcon";
import { CloudPage, Composer, Suggestions } from "./CloudShared";
import { CheckInButton } from "./CheckInButton";
import { Poem } from "./Poem";
import sky from "./sky.webp";
import dusk from "./dusk.webp";
import flight from "./flight.svg";

const date = new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric", timeZone });
const heading = { fontSize: { xs: 17, sm: 19 }, fontWeight: 600 };
function MyFiles() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [files, setFiles] = useState<FileResponse[]>();
  const [failed, setFailed] = useState(false);
  const [grid, setGrid] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useAppSelector((s) => s.globalState.pinedGeneration);
  const pins = SessionManager.currentLoginOrNull()?.user.pined ?? [];
  useEffect(() => {
    let active = true;
    void Promise.resolve(dispatch(loadSiteConfig("explorer"))).catch(() => {});
    dispatch(getFileList({ uri: defaultPath, page_size: 40, order_by: "updated_at", order_direction: "desc" }))
      .then((list) => {
        if (active) setFiles((list.files ?? []).filter((f) => !f.metadata?.[Metadata.upload_session_id]));
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [dispatch, attempt]);
  const folders = (files ?? []).filter((f) => f.type === FileType.folder);
  const shortcuts = pins.length
    ? pins
        .slice(0, 4)
        .map((p) => ({
          uri: p.uri,
          label: p.name || p.uri.split("/").pop() || p.uri,
          file: folders.find((f) => f.path === p.uri),
        }))
    : folders.slice(0, 4).map((file) => ({ uri: file.path, label: file.name, file }));
  const recent = (files ?? [])
    .slice()
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
    .slice(0, 8);
  function open(file: FileResponse) {
    if (file.type === FileType.folder) dispatch(navigateToPath(0, file.path, file));
    else navigate("/home?" + new URLSearchParams({ path: defaultPath, open: file.id }));
  }
  if (failed)
    return (
      <Stack direction="row" alignItems="center" gap={1} mt={3}>
        暂时无法加载文件。
        <Button
          onClick={() => {
            setFailed(false);
            setAttempt((a) => a + 1);
          }}
        >
          重试
        </Button>
      </Stack>
    );
  if (!files) return <Skeleton variant="rounded" height={112} sx={{ mt: 3, borderRadius: 3 }} />;
  return (
    <>
      {!!shortcuts.length && (
        <Box component="section" mt={{ xs: 2.5, sm: 3.5 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" mb={1.5}>
            <Typography component="h2" sx={heading}>
              快速访问
            </Typography>
            <Button component={Link} to="/home" size="small" endIcon={<ChevronRightRounded />}>
              我的文件
            </Button>
          </Stack>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "repeat(2,minmax(0,1fr))", md: "repeat(4,minmax(0,1fr))" },
              gap: { xs: 1, md: 2 },
            }}
          >
            {shortcuts.map(({ uri, label, file }) => (
              <ButtonBase
                key={uri}
                onClick={() => dispatch(navigateToPath(0, uri, file))}
                sx={{
                  textAlign: "left",
                  px: { xs: 1.1, sm: 2 },
                  py: { xs: 1.5, sm: 2.2 },
                  justifyContent: "start",
                  gap: { xs: 1, sm: 1.6 },
                  border: 1,
                  borderColor: "divider",
                  borderRadius: "14px",
                  minWidth: 0,
                  "@media (prefers-reduced-motion: no-preference)": {
                    transition: "transform .18s ease, border-color .18s",
                    "&:hover": { transform: "translateY(-2px)" },
                  },
                  "&:hover,&:focus-visible": { borderColor: "primary.main", bgcolor: "action.hover" },
                }}
              >
                {file ? (
                  <FileIcon
                    file={file}
                    iconProps={{ sx: { fontSize: { xs: 33, sm: 43 } } }}
                    sx={{ p: 0, display: "flex" }}
                  />
                ) : (
                  <PinDropOutlined color="primary" sx={{ fontSize: 32 }} />
                )}
                <Box minWidth={0}>
                  <Typography noWrap fontSize={{ xs: 14, sm: 15 }} fontWeight={500}>
                    {label}
                  </Typography>
                  <Typography variant="caption" noWrap display="block" color="text.secondary">
                    {pins.length ? "已固定" : file && date.format(new Date(file.updated_at)) + " 更新"}
                  </Typography>
                </Box>
              </ButtonBase>
            ))}
          </Box>
        </Box>
      )}
      <Box component="section" mt={{ xs: 2.5, sm: 3.5 }}>
        <Stack direction="row" alignItems="center" gap={0.6} mb={1.25}>
          <Typography component="h2" sx={{ ...heading, mr: "auto" }}>
            最近更新
          </Typography>
          <Button component={Link} size="small" to="/home" endIcon={<ChevronRightRounded />}>
            查看全部
          </Button>
          {[ListRounded, GridViewRounded].map((Icon, i) => (
            <Tooltip key={i} title={i ? "网格视图" : "列表视图"}>
              <IconButton
                aria-pressed={!!i === grid}
                aria-label={i ? "网格视图" : "列表视图"}
                size="small"
                color={!!i === grid ? "primary" : "default"}
                onClick={() => setGrid(!!i)}
                sx={{ borderRadius: 2, bgcolor: !!i === grid ? "action.selected" : undefined }}
              >
                <Icon fontSize="small" />
              </IconButton>
            </Tooltip>
          ))}
        </Stack>
        {!recent.length ? (
          <Box sx={{ textAlign: "center", py: 5, color: "text.secondary" }}>
            还没有文件。
            <Button component={Link} to="/home">
              前往网盘上传
            </Button>
          </Box>
        ) : (
          <>
            {!grid && (
              <Stack
                direction="row"
                sx={{
                  display: { xs: "none", sm: "flex" },
                  px: 2,
                  py: 1.1,
                  gap: 1.5,
                  bgcolor: "action.hover",
                  borderRadius: 2,
                  color: "text.secondary",
                  fontSize: 13,
                }}
              >
                <Box flex={1}>文件名</Box>
                <Box width="20%">大小</Box>
                <Box width="16%">修改日期</Box>
                <Box width={18} />
              </Stack>
            )}
            <Box
              sx={
                grid
                  ? { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(145px,45%),1fr))", gap: 1.5 }
                  : undefined
              }
            >
              {recent.map((file) => (
                <ButtonBase
                  key={file.id}
                  onClick={() => open(file)}
                  sx={{
                    minWidth: 0,
                    width: "100%",
                    px: { xs: 1, sm: 2 },
                    py: grid ? 2.5 : 1.6,
                    display: "flex",
                    flexDirection: grid ? "column" : "row",
                    gap: 1.5,
                    textAlign: grid ? "center" : "left",
                    border: grid ? 1 : 0,
                    borderBottom: 1,
                    borderRadius: grid ? "13px" : 0,
                    borderColor: "divider",
                    "&:hover,&:focus-visible": { bgcolor: "action.hover", borderRadius: 2 },
                  }}
                >
                  <FileIcon
                    file={file}
                    sx={{ p: 0, display: "flex" }}
                    iconProps={{ sx: { fontSize: grid ? 48 : 29 } }}
                  />
                  <Box sx={{ flex: 1, minWidth: 0, maxWidth: "100%" }}>
                    <Typography noWrap variant="body2" fontWeight={500}>
                      {file.name}
                    </Typography>
                    <Typography
                      color="text.secondary"
                      noWrap
                      variant="caption"
                      display={{ xs: "block", sm: grid ? "block" : "none" }}
                    >
                      {file.type === FileType.file ? sizeToString(file.size) + " · " : ""}
                      {date.format(new Date(file.updated_at))}
                    </Typography>
                  </Box>
                  {!grid && (
                    <>
                      <Typography
                        display={{ xs: "none", sm: "block" }}
                        width="20%"
                        color="text.secondary"
                        variant="body2"
                      >
                        {file.type === FileType.file ? sizeToString(file.size) : "文件夹"}
                      </Typography>
                      <Typography
                        display={{ xs: "none", sm: "block" }}
                        width="16%"
                        color="text.secondary"
                        variant="body2"
                      >
                        {date.format(new Date(file.updated_at))}
                      </Typography>
                      <ChevronRightRounded color="disabled" sx={{ fontSize: 18 }} />
                    </>
                  )}
                </ButtonBase>
              ))}
            </Box>
          </>
        )}
      </Box>
    </>
  );
}

export function HomePage() {
  const user = SessionManager.currentLoginOrNull()?.user;
  const site = useAppSelector((s) => s.siteConfig.basic.config.title) || "OpenPDrive";
  const navigate = useNavigate();
  const [query, write] = useState("");
  const ask = (question: string) => navigate("/ai", { state: { question } });
  const hour = new Date().getHours();
  const greeting = hour < 5 || hour >= 18 ? "晚上好" : hour < 11 ? "早上好" : hour < 14 ? "中午好" : "下午好";
  return (
    <CloudPage title="首页">
      <Box sx={{ overflow: "auto", flex: 1 }}>
        <Container maxWidth="xl" sx={{ px: { xs: 1.75, sm: 3, lg: 4.5 }, py: { xs: 1.75, md: 3.5 } }}>
          <Box
            component="section"
            sx={(t) => ({
              position: "relative",
              containerType: "inline-size",
              isolation: "isolate",
              overflow: "hidden",
              borderRadius: { xs: "17px", md: "21px" },
              p: { xs: 2, sm: 3.5, lg: 4.5 },
              color: t.palette.mode === "dark" ? "#f2f6ff" : "#142e54",
              backgroundImage: 'url("' + (t.palette.mode === "dark" ? dusk : sky) + '")',
              backgroundSize: { xs: "190% 100%", sm: "100% 100%" },
              backgroundPosition: "90% center",
              "@media (prefers-reduced-motion: no-preference)": {
                "& img": { transition: "transform .45s ease" },
                "&:focus-within img": { transform: "translate(4px,-3px)" },
              },
            })}
          >
            <Box
              component="img"
              alt=""
              src={flight}
              sx={{
                position: "absolute",
                zIndex: -1,
                objectFit: "contain",
                objectPosition: "right top",
                height: { xs: 108, sm: "94%" },
                width: { xs: "69%", sm: "53%" },
                right: { xs: -33, sm: -18, lg: 0 },
                top: { xs: -3, sm: 4 },
                pointerEvents: "none",
              }}
            />
            <Stack
              direction={{ xs: "column", sm: "row" }}
              alignItems={{ xs: "flex-start", sm: "center" }}
              gap={{ xs: 0.75, sm: 2 }}
              maxWidth={{ xs: "62%", sm: "68%" }}
              sx={{
                "@container (max-width: 520px)": {
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: 0.75,
                  "& h1": { fontSize: 22 },
                },
              }}
            >
              <Typography component="h1" fontWeight={700} fontSize={{ xs: 22, sm: 29, lg: 34 }} noWrap maxWidth="100%">
                {user ? greeting + "，" + user.nickname : site}
              </Typography>
              {user && <CheckInButton key={user.id} />}
            </Stack>
            <Poem />
            {user ? (
              <Box
                component="form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (query.trim()) ask(query.trim());
                }}
                sx={(t) => ({
                  display: "flex",
                  alignItems: "center",
                  bgcolor: "background.paper",
                  gap: 1.25,
                  mt: { xs: 1, sm: 1.75 },
                  p: { xs: 0.75, sm: 1.25 },
                  pl: { xs: 1.4, sm: 2 },
                  borderRadius: "15px",
                  width: { xs: "100%", sm: "63%" },
                  maxWidth: 700,
                  "@container (max-width: 520px)": { width: "100%" },
                  boxShadow: "0 5px 20px #14398414",
                  "&:focus-within": { boxShadow: "0 0 0 3px " + alpha(t.palette.primary.main, 0.22) },
                })}
              >
                <AutoAwesomeRounded color="primary" fontSize="small" />
                <InputBase
                  inputProps={{ "aria-label": "向 AI 提问", maxLength: 1500 }}
                  placeholder="向 AI 提问，或在问答页引用文件"
                  value={query}
                  onChange={(e) => write(e.target.value)}
                  sx={{ flex: 1, minWidth: 0, fontSize: { xs: 13, sm: 15 } }}
                />
                <IconButton
                  type={query.trim() ? "submit" : "button"}
                  aria-label={query.trim() ? "发送问题" : "打开 AI 助手"}
                  onClick={() => {
                    if (!query.trim()) navigate("/ai");
                  }}
                  sx={{
                    bgcolor: "primary.main",
                    color: "primary.contrastText",
                    borderRadius: "11px",
                    width: 36,
                    height: 36,
                    "&:hover": { bgcolor: "primary.dark" },
                  }}
                >
                  <ArrowUpwardRounded fontSize="small" />
                </IconButton>
              </Box>
            ) : (
              <Box mt={1.75} maxWidth={680}>
                <Composer ask={ask} />
              </Box>
            )}
            <Stack
              direction="row"
              mt={1.75}
              flexWrap="wrap"
              gap={{ xs: 0.75, sm: 1.25 }}
              sx={(t) => ({
                "& .MuiButton-root": {
                  fontSize: { xs: 12, sm: 13 },
                  px: { xs: 1.15, sm: 1.7 },
                  borderRadius: "20px",
                  color: "inherit",
                  bgcolor: alpha(t.palette.background.paper, 0.76),
                  "&:hover": { bgcolor: "background.paper" },
                },
                "& .MuiButton-startIcon": { mr: 0.65, color: "primary.main" },
                "@container (max-width: 282px)": {
                  gap: 0.5,
                  "& .MuiButton-root": { px: 0.75, minWidth: 0 },
                  "& .MuiButton-startIcon": { mr: 0.35 },
                },
              })}
            >
              {user ? (
                <>
                  <Button size="small" startIcon={<DescriptionOutlined />} onClick={() => ask("请为我总结这份资料。")}>
                    总结文档
                  </Button>
                  <Button size="small" component={Link} to="/drive?tab=1" startIcon={<DriveFileMoveOutlined />}>
                    智能整理
                  </Button>
                  <Button
                    size="small"
                    startIcon={<ChecklistRounded />}
                    onClick={() => ask("提取这份资料中的待办事项。")}
                  >
                    提取待办
                  </Button>
                </>
              ) : (
                <Suggestions ask={ask} />
              )}
            </Stack>
          </Box>
          {user ? (
            <MyFiles />
          ) : (
            <Stack alignItems="center" gap={2} py={4}>
              <Typography variant="body2" color="text.secondary">
                示例问答使用预设回答。登录后可管理和分享你的文件。
              </Typography>
              <Button component={Link} to="/session" variant="contained" endIcon={<ArrowForwardRounded />}>
                登录{site}
              </Button>
            </Stack>
          )}
          <Typography display="block" align="center" variant="caption" color="text.secondary" pt={3}>
            OpenPDrive · Powered by Cloudreve
          </Typography>
        </Container>
      </Box>
    </CloudPage>
  );
}
