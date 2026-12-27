import { EmojiEventsRounded, FavoriteRounded, RefreshRounded } from "@mui/icons-material";
import {
  alpha,
  Avatar,
  Box,
  Button,
  Container,
  Divider,
  FormControlLabel,
  IconButton,
  Pagination,
  Paper,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import { useState } from "react";
import PageTitle from "../../router/PageTitle";
import PageContainer from "../Pages/PageContainer";
import { useAPI, useLoad, Wait, success } from "./Shared";

type Entry = { name: string; rank: number; cents: number; me?: boolean };
type Board = { total: number; count: number; items: Entry[]; mine?: Entry; auto: boolean; named: boolean };
export const rmb = (cents: number) =>
  "¥" + (cents / 100).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function Sponsors() {
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const request = useAPI();
  const state = useLoad<Board>("/drive/sponsors?page=" + page);
  const data = state.value;
  const visibility = async (named: boolean) => {
    setBusy(true);
    try {
      await request("/drive/sponsors", { named }, "PUT");
      success(named ? "已开启昵称展示" : "已隐藏完整昵称");
      state.reload();
    } catch {
      // Request errors are displayed by the shared client.
    } finally {
      setBusy(false);
    }
  };
  return (
    <PageContainer>
      <PageTitle title="赞助榜" />
      <Container maxWidth="md" sx={{ pb: 5, px: { xs: 1, sm: 3 } }}>
        <Stack spacing={2.5}>
          <Stack direction="row" alignItems="center" justifyContent="space-between">
            <Typography variant="h5" fontWeight={650}>
              赞助榜
            </Typography>
            <IconButton aria-label="刷新赞助榜" onClick={state.reload}>
              <RefreshRounded />
            </IconButton>
          </Stack>
          {!data ? (
            <Wait state={state} />
          ) : (
            <>
              <Paper
                variant="outlined"
                sx={(theme) => ({
                  position: "relative",
                  overflow: "hidden",
                  borderRadius: 3,
                  p: { xs: 2.5, sm: 3.5 },
                  backgroundImage: `linear-gradient(110deg, ${alpha(theme.palette.primary.main, 0.09)}, ${alpha(
                    theme.palette.info.main,
                    0.02,
                  )})`,
                })}
              >
                <FavoriteRounded
                  aria-hidden
                  sx={{
                    position: "absolute",
                    right: { xs: -32, sm: 4 },
                    top: -10,
                    fontSize: { xs: 148, sm: 194 },
                    transform: "rotate(-14deg)",
                    color: "primary.main",
                    opacity: 0.09,
                  }}
                />
                <Stack spacing={1} sx={{ position: "relative" }}>
                  <Stack direction="row" alignItems="center" spacing={1}>
                    <FavoriteRounded color="primary" fontSize="small" />
                    <Typography variant="body2" fontWeight={600}>
                      感谢每一位支持者
                    </Typography>
                  </Stack>
                  <Typography
                    variant="h3"
                    sx={{
                      fontWeight: 700,
                      fontSize: { xs: 32, sm: 42 },
                      fontVariantNumeric: "tabular-nums",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {rmb(data.total)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {data.count} 位用户累计支持
                  </Typography>
                </Stack>
              </Paper>
              <Paper variant="outlined" sx={{ borderRadius: 2, overflow: "hidden" }}>
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  alignItems={{ xs: "flex-start", sm: "center" }}
                  justifyContent="space-between"
                  sx={{ p: 2 }}
                >
                  <Box>
                    <Typography fontWeight={600}>我的支持</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {data.mine ? rmb(data.mine.cents) + " · 第 " + data.mine.rank + " 名" : "暂无赞助记录"}
                    </Typography>
                  </Box>
                  <FormControlLabel
                    sx={{ mr: 0 }}
                    control={
                      <Switch
                        checked={data.named}
                        disabled={busy}
                        onChange={(_, checked) => void visibility(checked)}
                      />
                    }
                    label={<Typography variant="body2">展示我的完整昵称</Typography>}
                  />
                </Stack>
                <Divider />
                {!data.items.length && (
                  <Box sx={{ p: 4, textAlign: "center" }}>
                    <EmojiEventsRounded sx={{ fontSize: 38, color: "text.disabled" }} />
                    <Typography color="text.secondary">{data.count ? "本页暂无记录" : "还没有赞助记录"}</Typography>
                    {data.count > 0 && <Button onClick={() => setPage(1)}>返回第一页</Button>}
                  </Box>
                )}
                {data.items.map((item, index) => (
                  <Stack
                    key={index}
                    direction="row"
                    alignItems="center"
                    spacing={{ xs: 1, sm: 2 }}
                    sx={{
                      px: { xs: 1.5, sm: 2.5 },
                      py: 1.65,
                      borderTop: index ? 1 : 0,
                      borderColor: "divider",
                      bgcolor: item.me ? "action.selected" : undefined,
                    }}
                  >
                    <Box sx={{ width: 32, textAlign: "center", flexShrink: 0 }}>
                      {item.rank <= 3 ? (
                        <EmojiEventsRounded
                          titleAccess={"第 " + item.rank + " 名"}
                          sx={{ verticalAlign: "middle", color: ["#cb8a14", "#8999b3", "#b97853"][item.rank - 1] }}
                        />
                      ) : (
                        <Typography variant="body2" color="text.secondary">
                          {item.rank}
                        </Typography>
                      )}
                    </Box>
                    <Avatar
                      sx={{
                        width: 34,
                        height: 34,
                        fontSize: 15,
                        bgcolor: item.me ? "primary.main" : "action.hover",
                        color: item.me ? "primary.contrastText" : "text.primary",
                      }}
                    >
                      {Array.from(item.name)[0]}
                    </Avatar>
                    <Typography noWrap sx={{ flex: 1, fontWeight: 550 }}>
                      {item.name}
                      {item.me ? "（我）" : ""}
                    </Typography>
                    <Typography sx={{ fontWeight: 650, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                      {rmb(item.cents)}
                    </Typography>
                  </Stack>
                ))}
              </Paper>
              {data.count > 20 && (
                <Pagination
                  size="small"
                  sx={{ alignSelf: "center" }}
                  count={Math.ceil(data.count / 20)}
                  page={page}
                  onChange={(_, n) => setPage(n)}
                />
              )}
              <Typography variant="body2" color="text.secondary">
                {data.auto
                  ? "统计已确认的站内人民币实付和管理员补录的赞助，积分消费不重复计入。"
                  : "当前榜单仅统计管理员录入的赞助。"}{" "}
                金额相同的用户并列。
              </Typography>
            </>
          )}
        </Stack>
      </Container>
    </PageContainer>
  );
}
