import { ArrowUpwardRounded, CompareArrowsRounded, SubjectRounded, ChecklistRounded } from "@mui/icons-material";
import { alpha, Box, Button, Chip, IconButton, InputBase, Stack, Typography, useTheme } from "@mui/material";
import { ReactNode, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import PageTitle from "../../../router/PageTitle.tsx";
import SessionManager from "../../../session";
import Logo from "../../Common/Logo.tsx";
import DarkThemeSwitcher from "../../Frame/NavBar/DarkThemeSwitcher.tsx";
import SparkleFilled from "../../Icons/SparkleFilled.tsx";

export const examples = [
  {
    label: "总结产品手册",
    prompt: "产品手册的核心内容是什么？",
    match: /产品|手册|轻行|总结/,
    answer: "轻行有标准版和专业版。两款都支持云端同步，专业版还支持离线编辑和团队批注。",
    source: "轻行系列产品手册.pdf · 第 3 页",
    quote: "标准版支持多端云同步。专业版包含标准版的全部功能，另支持离线编辑、团队批注。",
  },
  {
    label: "对比两个版本",
    prompt: "哪个版本支持离线使用？",
    match: /离线|版本|对比|区别|断网/,
    answer: "专业版支持离线使用。断网后可以编辑已下载的文件，联网后自动同步。",
    source: "轻行系列产品手册.pdf · 第 8 页",
    quote: "专业版可在离线状态下编辑已下载的文件。网络恢复后，修改将自动同步至云端。标准版需联网使用。",
  },
  {
    label: "提取会议待办",
    prompt: "上次会议有哪些待办？",
    match: /会议|待办|周会/,
    answer: "小林周三前更新产品截图，元宝周五前核对报价。发布前还要完成离线同步测试。",
    source: "产品周会纪要.docx · 第 2 页",
    quote: "本周跟进事项：小林负责产品截图（周三），元宝复核渠道报价（周五）。发布前测试断网编辑、联网同步。",
  },
];

const icons = [SubjectRounded, CompareArrowsRounded, ChecklistRounded];

export function CloudPage({ title, children }: { title: string; children: ReactNode }) {
  const member = !!SessionManager.currentLoginOrNull();
  const path = useLocation().pathname;
  const dark = useTheme().palette.mode === "dark";
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        bgcolor: "background.paper",
        ...(member
          ? {
              border: { sm: 1 },
              borderColor: { sm: "divider" },
              borderRadius: { sm: 1 },
              overflow: "hidden",
              mb: { sm: 1 },
              height: { xs: "calc(100dvh - 56px)", sm: "auto" },
              flex: { xs: "none", sm: 1 },
            }
          : { height: "100dvh" }),
      }}
    >
      <PageTitle title={title} />
      {!member && (
        <Stack
          direction="row"
          alignItems="center"
          sx={{
            px: { xs: 2, sm: 4, lg: 7 },
            height: 68,
            flexShrink: 0,
            bgcolor: dark ? "grey.900" : "background.paper",
            borderBottom: 1,
            borderColor: "divider",
          }}
        >
          <Link to="/" aria-label="指向云盘首页">
            <Logo sx={{ width: { xs: 118, sm: 142 } }} />
          </Link>
          <Box sx={{ flex: 1 }} />
          <Button component={Link} to={path === "/" ? "/ai" : "/"} color="inherit" size="small">
            {path === "/" ? "AI 问答" : "首页"}
          </Button>
          <Box sx={{ display: { xs: "none", sm: "block" } }}>
            <DarkThemeSwitcher />
          </Box>
          <Button variant="contained" size="small" sx={{ ml: 1 }} component={Link} to="/session">
            登录
          </Button>
        </Stack>
      )}
      {children}
    </Box>
  );
}

export function Suggestions({ ask }: { ask: (text: string) => void }) {
  return (
    <Stack direction="row" justifyContent="center" flexWrap="wrap" useFlexGap gap={1}>
      {examples.map((example, i) => {
        const Icon = icons[i];
        return (
          <Chip
            key={example.label}
            variant="outlined"
            label={example.label}
            icon={<Icon />}
            onClick={() => ask(example.prompt)}
            sx={{
              bgcolor: "background.paper",
              fontSize: 13,
              height: 34,
              borderColor: "divider",
              "& .MuiChip-icon": { fontSize: 17, ml: 1.25, color: "primary.main" },
            }}
          />
        );
      })}
    </Stack>
  );
}

export function Composer({
  ask,
  followUp = false,
  controlled,
}: {
  ask: (text: string) => void;
  followUp?: boolean;
  controlled?: { draft: string; write: (v: string) => void; disabled: boolean };
}) {
  const [local, update] = useState("");
  const draft = controlled?.draft ?? local,
    setDraft = controlled?.write ?? update;
  const member = !!SessionManager.currentLoginOrNull();
  const submit = () => {
    const text = draft.trim();
    if (!text || controlled?.disabled) return;
    ask(text);
    if (!controlled) setDraft("");
  };
  return (
    <Box
      component="form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      sx={(theme) => ({
        bgcolor: "background.paper",
        width: "100%",
        p: 1.5,
        pl: 2.25,
        borderRadius: "20px",
        border: 1,
        borderColor: alpha(theme.palette.primary.main, 0.26),
        boxShadow: "0 6px 26px " + alpha(theme.palette.primary.dark, theme.palette.mode === "dark" ? 0.05 : 0.09),
        "&:focus-within": { borderColor: "primary.main" },
      })}
    >
      <InputBase
        fullWidth
        multiline
        minRows={2}
        maxRows={4}
        inputProps={{ "aria-label": "向 AI 提问", maxLength: 1500 }}
        placeholder={
          followUp ? "继续提问…" : member ? "输入问题，或在问答页引用网盘资料…" : "试着问问，哪个版本支持离线使用？"
        }
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <Stack direction="row" alignItems="center" spacing={0.75} mt={0.5}>
        <SparkleFilled color="primary" sx={{ fontSize: 18 }} />
        <Typography variant="body2" color="primary" fontWeight={500}>
          指向 AI
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {member ? (controlled ? "· 按用量计费" : "· 前往问答页确认发送") : "· 示例资料"}
        </Typography>
        <Box sx={{ flexGrow: 1 }} />
        <IconButton
          type="submit"
          aria-label="发送问题"
          disabled={!draft.trim() || controlled?.disabled}
          sx={{
            width: 36,
            height: 36,
            bgcolor: "primary.main",
            color: "primary.contrastText",
            "&:hover": { bgcolor: "primary.dark" },
            "&.Mui-disabled": { bgcolor: "action.disabledBackground", color: "text.secondary" },
          }}
        >
          <ArrowUpwardRounded fontSize="small" />
        </IconButton>
      </Stack>
    </Box>
  );
}
