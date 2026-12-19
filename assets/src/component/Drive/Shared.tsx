import { Box, Button, Container, Paper, Stack, Tab, Tabs, Typography, LinearProgress } from "@mui/material";
import { ReactNode, useCallback, useEffect, useState } from "react";
import { send } from "../../api/request";
import { useAppDispatch } from "../../redux/hooks";
import PageContainer from "../Pages/PageContainer";
import PageTitle from "../../router/PageTitle";
import { useSearchParams } from "react-router-dom";
import { enqueueSnackbar } from "notistack";
export const row = { direction: { xs: "column", sm: "row" }, spacing: 1.5 } as const;
export const success = (message: string) => enqueueSnackbar(message, { variant: "success" });
export function useAPI() {
  const dispatch = useAppDispatch();
  return useCallback(
    <T,>(path: string, data?: unknown, method = data === undefined ? "GET" : "POST") =>
      dispatch(
        send<T>(path, {
          method,
          data,
          headers: data instanceof File ? { "Content-Type": "application/octet-stream" } : undefined,
        }),
      ),
    [dispatch],
  );
}
export function useLoad<T>(path: string) {
  const req = useAPI();
  const [value, set] = useState<T>();
  const [retry, refresh] = useState(0);
  const [failed, fail] = useState(false);
  useEffect(() => {
    let alive = true;
    fail(false);
    set(undefined);
    req<T>(path)
      .then((x) => {
        if (alive) set(x);
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
    };
  }, [path, retry, req]);
  return { value, set, failed, reload: () => refresh((v) => v + 1) };
}
export function Run({
  on,
  children,
  disabled = false,
  secondary = false,
}: {
  on: () => Promise<unknown>;
  children: ReactNode;
  disabled?: boolean;
  secondary?: boolean;
}) {
  const [busy, set] = useState(false);
  return (
    <Button
      sx={{ alignSelf: "flex-start", whiteSpace: "nowrap" }}
      variant={secondary ? "outlined" : "contained"}
      disabled={disabled || busy}
      onClick={async () => {
        set(true);
        try {
          await on();
        } catch {
        } finally {
          set(false);
        }
      }}
    >
      {busy ? "处理中…" : children}
    </Button>
  );
}
export function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 2 }}>
      <Stack spacing={2.25}>
        <Box>
          <Typography fontWeight={600} variant="h6">
            {title}
          </Typography>
          {sub && (
            <Typography mt={0.5} color="text.secondary" variant="body2">
              {sub}
            </Typography>
          )}
        </Box>
        {children}
      </Stack>
    </Paper>
  );
}
export function Shell({
  title,
  tabs,
  children,
}: {
  title: string;
  tabs: string[];
  children: (tab: number) => ReactNode;
}) {
  const [q, set] = useSearchParams();
  const idx = Number(q.get("tab")) || 0;
  return (
    <PageContainer>
      <PageTitle title={title} />
      <Container maxWidth="md" sx={{ pb: 5 }}>
        <Typography variant="h5" fontWeight={600}>
          {title}
        </Typography>
        <Tabs
          variant="scrollable"
          allowScrollButtonsMobile
          value={idx}
          onChange={(_, tab) => set({ tab: String(tab) })}
          sx={{ my: 2, borderBottom: 1, borderColor: "divider" }}
        >
          {tabs.map((t) => (
            <Tab key={t} label={t} />
          ))}
        </Tabs>
        <Stack spacing={2}>{children(idx)}</Stack>
        <Typography display="block" variant="caption" color="text.secondary" mt={4} align="center">
          OpenPDrive-1.3.0（Powered by Cloudreve）
        </Typography>
      </Container>
    </PageContainer>
  );
}
export type Entry = { Time: number; Delta: number; Details: string; UID: number; Ref: string; Held: number };
export type Wallet = {
  balance: number;
  ledger: Entry[];
  ai: boolean;
  fallback: boolean;
  model: string;
  rate: number;
  limit: number;
  pay: boolean;
  cents: number;
  points: number;
};
export function Ledger({ items, admin }: { items: Entry[]; admin?: boolean }) {
  return (
    <Card title="积分明细" sub="最近 100 笔记录">
      {!items.length && <Typography color="text.secondary">暂无流水</Typography>}
      {items.map((i) => (
        <Stack
          direction="row"
          key={i.Ref}
          alignItems="center"
          gap={2}
          sx={{ borderTop: 1, borderColor: "divider", pt: 1.5 }}
        >
          <Box sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
            <Typography variant="body2">
              {admin && "#" + i.UID + " · "}
              {i.Details}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {new Date(i.Time).toLocaleString()} {i.Ref.startsWith("afdian/") && " · " + i.Ref.slice(7)}
            </Typography>
          </Box>
          <Typography fontWeight={600} color={i.Delta > 0 ? "success.main" : "text.primary"}>
            {i.Held ? "冻结 " : ""}
            {i.Delta > 0 ? "+" : ""}
            {i.Delta}
          </Typography>
        </Stack>
      ))}
    </Card>
  );
}
export function Wait({ state }: { state: { failed: boolean; reload: () => void } }) {
  return state.failed ? <Button onClick={state.reload}>加载失败，点击重试</Button> : <LinearProgress />;
}
