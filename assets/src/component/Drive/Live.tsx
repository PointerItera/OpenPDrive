import { useState } from "react";
import { Box, Button, Stack, Typography, TextField, Alert, Chip, Container, LinearProgress } from "@mui/material";
import { Link } from "react-router-dom";
import { Composer } from "../Pages/Cloud/CloudShared";
import { useAPI, useLoad, Wallet, Wait } from "./Shared";
import SparkleFilled from "../Icons/SparkleFilled";
type Answer = { Answer: string; Cost: number; Tokens: number; Model: string };
export function Live({ initial }: { initial?: string }) {
  const api = useAPI(),
    wallet = useLoad<Wallet>("/drive/wallet");
  const [file, set] = useState(""),
    [busy, wait] = useState(false);
  const [history, show] = useState<{ q: string; a: Answer }[]>([]);
  const [draft, write] = useState(initial ?? "");
  const v = wallet.value;
  async function ask(text: string) {
    if (busy) return;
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
                  {v.model} · 每千 tokens {v.rate} 积分 · 单次最多 {v.limit} 积分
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
