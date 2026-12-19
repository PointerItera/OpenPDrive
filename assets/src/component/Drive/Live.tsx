import {
  AddRounded,
  AttachFileRounded,
  ChecklistRounded,
  CloseRounded,
  DescriptionOutlined,
  FolderOutlined,
  NorthWestRounded,
  SendRounded,
  SettingsOutlined,
} from "@mui/icons-material";
import { AssistantIcon } from "./AssistantIcon";
import { IconButton, InputBase } from "@mui/material";
import { useState, useEffect, useRef } from "react";
import { Box, Button, Stack, Typography, TextField, Alert, Chip, Container, LinearProgress } from "@mui/material";
import { Link } from "react-router-dom";
import { Composer } from "../Pages/Cloud/CloudShared";
import { useAPI, useLoad, Wallet, Wait } from "./Shared";
import SparkleFilled from "../Icons/SparkleFilled";
type Answer = { Answer: string; Cost: number; Tokens: number; Model: string };
export function Live({
  initial,
  compact,
}: {
  initial?: string;
  compact?: { icon: string; close: () => void; open: boolean };
}) {
  const api = useAPI(),
    wallet = useLoad<Wallet>("/drive/wallet");
  const [file, set] = useState(""),
    [busy, wait] = useState(false);
  const [history, show] = useState<{ q: string; a: Answer }[]>([]);
  const [draft, write] = useState(initial ?? "");
  const v = wallet.value;
  async function ask(text: string) {
    text = text.trim();
    if (busy || !text || !v?.ai) return;
    setPending(text);
    wait(true);
    try {
      const previous = history
        .slice(-2)
        .map(({ q, a }) => q + "\n" + a.Answer)
        .join("\n")
        .slice(-2400);
      const a = await api<Answer>("/drive/ask", {
        Question: previous ? previous + "\n用户的新问题：" + text : text,
        File: file.trim(),
      });
      show([...history, { q: text, a }]);
      write("");
      wallet.set((w) => (w ? { ...w, balance: w.balance - a.Cost } : w));
    } catch {
    } finally {
      wait(false);
    }
  }
  const log = useRef<HTMLDivElement>(null);
  const [attach, setAttach] = useState(false);
  const [pending, setPending] = useState("");
  useEffect(() => {
    const el = log.current;
    if (el && compact?.open) el.scrollTop = el.scrollHeight;
  }, [busy, history, compact?.open]);
  if (compact) {
    const prompts = [
      { icon: DescriptionOutlined, label: "帮我总结一份文档", text: "请总结文档中的关键结论和依据。", file: true },
      {
        icon: ChecklistRounded,
        label: "从会议纪要里提取待办",
        text: "请把会议纪要整理成待办、负责人和截止时间。",
        file: true,
      },
      {
        icon: FolderOutlined,
        label: "给我的文件设计一套分类规则",
        text: "请帮我设计一套简单的文件夹分类和命名规则。",
        file: false,
      },
    ];
    return (
      <>
        <Stack
          direction="row"
          alignItems="center"
          gap={0.5}
          sx={{ px: 1.5, py: 1, borderBottom: 1, borderColor: "divider" }}
        >
          <Typography fontWeight={600} sx={{ ml: 0.5, flexGrow: 1 }}>
            指向 AI
          </Typography>
          <Button size="small" component={Link} to="/wallet" onClick={compact.close}>
            {v?.balance ?? "—"} 积分
          </Button>
          <IconButton
            size="small"
            aria-label="新对话"
            title="新对话"
            disabled={busy}
            onClick={() => {
              show([]);
              write("");
              set("");
              setAttach(false);
            }}
          >
            <AddRounded fontSize="small" />
          </IconButton>
          <IconButton
            size="small"
            aria-label="悬浮窗设置"
            title="悬浮窗设置"
            component={Link}
            to="/settings?tab=preference#assistant"
            onClick={compact.close}
          >
            <SettingsOutlined fontSize="small" />
          </IconButton>
          <IconButton size="small" aria-label="收起指向 AI" title="收起" onClick={compact.close}>
            <CloseRounded fontSize="small" />
          </IconButton>
        </Stack>
        <Box
          ref={log}
          sx={{
            flex: 1,
            overflowY: "auto",
            overscrollBehavior: "contain",
            px: 2.25,
            py: 2,
            background: "linear-gradient(155deg,rgba(39,185,222,.07), transparent 55%)",
          }}
        >
          {!v ? (
            <Wait state={wallet} />
          ) : !v.ai ? (
            <Alert severity="info">管理员尚未启用 AI 网关。</Alert>
          ) : !history.length && !busy ? (
            <Stack gap={1}>
              <AssistantIcon icon={compact.icon} size={44} />
              <Typography variant="h6" fontWeight={600} mt={0.75}>
                今天想处理什么？
              </Typography>
              <Typography color="text.secondary" variant="body2" mb={1}>
                选个问题，或直接输入你的想法。
              </Typography>
              {prompts.map(({ icon: Icon, label, text, file }) => (
                <Button
                  key={label}
                  startIcon={<Icon fontSize="small" color="primary" />}
                  onClick={() => {
                    write(text);
                    if (file) setAttach(true);
                  }}
                  sx={{
                    justifyContent: "start",
                    color: "text.primary",
                    borderRadius: 2.5,
                    px: 1.5,
                    py: 1,
                    border: 1,
                    borderColor: "divider",
                    bgcolor: "background.paper",
                    textAlign: "left",
                  }}
                >
                  {label}
                  <NorthWestRounded sx={{ ml: "auto", fontSize: 15, color: "text.secondary" }} />
                </Button>
              ))}
            </Stack>
          ) : (
            <Stack role="log" spacing={2}>
              {history.map(({ q, a }, i) => (
                <Stack key={i} gap={1.25}>
                  <Typography
                    variant="body2"
                    sx={{
                      alignSelf: "end",
                      px: 1.6,
                      py: 1.15,
                      maxWidth: "92%",
                      bgcolor: "primary.main",
                      color: "primary.contrastText",
                      borderRadius: "16px 16px 3px 16px",
                      overflowWrap: "anywhere",
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {q}
                  </Typography>
                  <Typography
                    variant="body2"
                    sx={{ lineHeight: 1.85, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                  >
                    {a.Answer}
                  </Typography>
                  <Typography color="text.secondary" variant="caption" sx={{ overflowWrap: "anywhere" }}>
                    {a.Model} · {a.Tokens} tokens · {a.Cost} 积分
                  </Typography>
                </Stack>
              ))}
              {busy && (
                <>
                  <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                    {pending}
                  </Typography>
                  <LinearProgress />
                </>
              )}
            </Stack>
          )}
        </Box>
        <Stack sx={{ p: 1.5, pt: 1 }} spacing={1}>
          {attach && (
            <TextField
              label="引用网盘文件"
              size="small"
              placeholder="/资料/会议纪要.md"
              value={file}
              disabled={busy}
              onChange={(e) => set(e.target.value)}
              helperText="发送 TXT、Markdown 或 CSV 开头 12 KB"
            />
          )}
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(draft);
            }}
            sx={{
              border: 1,
              borderColor: "divider",
              borderRadius: "16px",
              p: 1.25,
              "&:focus-within": { borderColor: "primary.main" },
            }}
          >
            <InputBase
              fullWidth
              multiline
              minRows={2}
              maxRows={4}
              placeholder="问点什么…"
              inputProps={{ "aria-label": "悬浮窗提问", maxLength: 1500 }}
              value={draft}
              disabled={busy || !v?.ai}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  void ask(draft);
                }
              }}
            />
            <Stack direction="row" alignItems="center" spacing={0.5}>
              <IconButton
                size="small"
                title="引用网盘文件"
                aria-label="引用网盘文件"
                aria-pressed={attach}
                color={attach ? "primary" : "default"}
                disabled={busy}
                onClick={() => {
                  if (attach) set("");
                  setAttach(!attach);
                }}
              >
                <AttachFileRounded fontSize="small" />
              </IconButton>
              <Typography variant="caption" color="text.secondary" flexGrow={1}>
                {v && v.rate + " 积分 / 千 tokens · 上限 " + v.limit}
              </Typography>
              <Button
                type="submit"
                variant="contained"
                size="small"
                disabled={busy || !draft.trim() || !v?.ai}
                endIcon={<SendRounded />}
              >
                发送
              </Button>
            </Stack>
          </Box>
          <Typography variant="caption" color="text.secondary" textAlign="center">
            问题和最近两轮对话将发送给{v?.fallback ? "主模型或备用模型" : "上游模型"}
          </Typography>
        </Stack>
      </>
    );
  }
  return (
    <Box sx={{ overflow: "auto", flex: 1 }}>
      <Container maxWidth="md" sx={{ py: 3 }}>
        <Stack spacing={2.5}>
          <Stack direction="row" gap={1} alignItems="center">
            <SparkleFilled color="primary" />
            <Typography variant="h6" flex={1}>
              AI 资料问答
            </Typography>
            <Button component={Link} to="/wallet">
              {v?.balance ?? "—"} 积分
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                show([]);
                write("");
                set("");
              }}
            >
              新对话
            </Button>
          </Stack>
          {!v ? (
            <Wait state={wallet} />
          ) : (
            <>
              {!v.ai ? (
                <Alert severity="info">管理员尚未启用 AI 网关。启用后可以在这里向模型提问，或指定一份网盘资料。</Alert>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  {v.model}
                  {v.fallback ? "（不可用时切换备用模型）" : ""} · 每千 tokens {v.rate} 积分 · 单次最多 {v.limit} 积分
                </Typography>
              )}
              {history.map(({ q, a }, i) => (
                <Stack key={i} gap={1.5}>
                  <Box
                    sx={{
                      alignSelf: "end",
                      maxWidth: "90%",
                      bgcolor: "action.hover",
                      px: 2,
                      py: 1.5,
                      borderRadius: 3,
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {q}
                  </Box>
                  <Typography sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.85 }}>
                    {a.Answer}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {a.Model} · {a.Tokens} tokens · {a.Cost} 积分
                  </Typography>
                </Stack>
              ))}
              {busy && <LinearProgress />}
              <TextField
                size="small"
                label="引用网盘文件（可选）"
                placeholder="/资料/会议纪要.md"
                value={file}
                onChange={(e) => set(e.target.value)}
                helperText="发送时会将问题和最近两轮对话交给上游模型。如指定 TXT、Markdown 或 CSV，还会附上文件开头 12 KB。"
              />
              <Composer
                ask={ask}
                controlled={{ draft, write, disabled: busy || !v.ai }}
                followUp={history.length > 0}
              />
              <Stack direction="row" flexWrap="wrap" gap={1}>
                <Chip variant="outlined" label="总结文档" onClick={() => write("请总结这份文档的重点。")} />
                <Chip variant="outlined" label="提取待办" onClick={() => write("请提取待办、负责人和截止时间。")} />
                <Chip
                  component={Link}
                  clickable
                  to="/drive?tab=1"
                  label="AI 智能整理"
                  color="primary"
                  variant="outlined"
                />
              </Stack>
            </>
          )}
        </Stack>
      </Container>
    </Box>
  );
}
