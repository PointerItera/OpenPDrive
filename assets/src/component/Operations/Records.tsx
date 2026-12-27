import { Link, useSearchParams } from "react-router-dom";
import { TrafficShop } from "../Drive/Sharing";
import { GiftForm } from "../Drive/Speed";
import { useLoad } from "../Drive/Shared";
import { Tabs, Tab } from "@mui/material";
import {
  WorkspacePremiumOutlined,
  StorageOutlined,
  DataUsageOutlined,
  ConfirmationNumberOutlined,
  ReceiptLongOutlined,
  AccountBalanceWalletOutlined,
} from "@mui/icons-material";
import { useEffect, useState, ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputAdornment,
  InputLabel,
  LinearProgress,
  MenuItem,
  Pagination,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { Add, ArrowForwardIos, History, Refresh, Search } from "@mui/icons-material";
import { enqueueSnackbar } from "notistack";
import { send, defaultOpts } from "../../api/request";
import { useAppDispatch } from "../../redux/hooks";
import { updateUserCapacity } from "../../redux/thunks/filemanager";
import PageTitle from "../../router/PageTitle";
import PageContainer from "../Pages/PageContainer";
import PageHeader from "../Pages/PageHeader";
import { PlanPanel, type Member } from "./Plans";
import { money } from "./PlanPrice";

type Kind = "orders" | "reports" | "events";
type Row = {
  id: number;
  user_id: number;
  nickname: string;
  created_ms: number;
  changed_ms: number;
  state: string;
  operator_id: number;
  title: string;
  gb: number;
  group_name?: string;
  payment_code?: string;
  cycle?: "month" | "year";
  points?: number;
  starts_ms: number;
  ends_ms: number;
  cents: number;
  instructions: string;
  share_code: string;
  target_name: string;
  reason: string;
  details: string;
  owner_id: number;
  reply: string;
  category: string;
  action_name: string;
  outcome: string;
  ip: string;
  target_id: string;
};
const names = { orders: "订单", reports: "滥用举报", events: "事件" };
const labels: Record<string, string> = {
  paid: "已收款",
  awaiting: "等待在线支付",
  review: "已付款待核对",
  pending: "待处理",
  cancelled: "已取消",
  refunded: "已退款",
  disabled: "已停用",
  dismissed: "已驳回",
  resolved: "已处理",
  success: "成功",
  failed: "失败",
};
const categories: Record<string, string> = {
  account: "账号",
  file: "文件",
  share: "分享",
  order: "订单",
  report: "举报",
  admin: "管理",
};
const options = {
  orders: ["awaiting", "review", "pending", "paid", "cancelled", "refunded"],
  reports: ["pending", "disabled", "resolved", "dismissed"],
  events: ["success", "failed", "pending"],
};
const date = (n: number) => new Date(n).toLocaleString("zh-CN", { hour12: false });
const identity = (r: Row) => (r.user_id ? (r.nickname || "用户") + " #" + r.user_id : "访客");
const stateName = (kind: Kind, state: string) =>
  state === "pending"
    ? kind === "orders"
      ? "待收款"
      : kind === "events"
        ? "待验证"
        : "待处理"
    : labels[state] ?? state;
const badge = (kind: Kind, state: string) => (
  <Chip
    label={stateName(kind, state)}
    size="small"
    variant="outlined"
    color={
      state === "failed" || state === "review" || state === "disabled"
        ? "error"
        : state === "pending"
          ? "warning"
          : ["paid", "success", "resolved"].includes(state)
            ? "success"
            : "default"
    }
  />
);
const detailLine = (label: string, value: ReactNode) => (
  <Stack direction="row" spacing={2} sx={{ py: 0.7 }}>
    <Typography color="text.secondary" variant="body2" sx={{ minWidth: 74 }}>
      {label}
    </Typography>
    <Box sx={{ typography: "body2", overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{value}</Box>
  </Stack>
);

function Detail({
  kind,
  row: r,
  personal,
  close,
  refresh,
}: {
  kind: Kind;
  row: Row;
  personal: boolean;
  close: () => void;
  refresh: () => void;
}) {
  const dispatch = useAppDispatch();
  const [action, setAction] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const actions: Record<string, string> = {
    paid: "确认收款",
    refunded: r.points ? "退回积分" : "登记退款",
    cancelled: "取消订单",
    dismissed: "驳回举报",
    resolved: "标记已处理",
    disabled: "停用分享",
  };
  const descriptions: Record<string, string> = {
    paid: "请先核实线下款项已到账。确认后立即增加该用户的存储额度。",
    refunded: r.payment_code
      ? "请先在支付平台完成原路退款。此处只登记退款，并撤销本次已发放的权益。"
      : r.points && !r.cycle
        ? "退回本单积分并收回对应的额外容量，保留用户已有文件。"
        : r.cycle
          ? "将全额退回本单积分，并撤销本次会员期限。仅支持从最新有效订单开始退款。"
          : "请先完成线下退款。确认后收回此订单增加的容量，用户已有文件会保留。",
    cancelled: "取消后，此订单无法再确认收款。",
    dismissed: "举报人可以看到驳回原因，分享链接保持可用。",
    resolved: "举报人可以看到处理结果，分享链接保持可用。",
    disabled: "此链接会失效，同一链接的待处理举报会一并关闭。分享者的原文件会保留。",
  };
  const submit = async () => {
    setBusy(true);
    try {
      await dispatch(
        send(personal ? "/orders/" + r.id : "/admin/" + kind + "/" + r.id, {
          method: personal ? "DELETE" : "POST",
          data: personal ? undefined : { state: action, reply: reply.trim() },
        }),
      );
      enqueueSnackbar("操作已完成", { variant: "success" });
      close();
      refresh();
    } catch {
      setBusy(false);
    }
  };
  const available =
    kind === "orders"
      ? r.state === "pending"
        ? personal
          ? ["cancelled"]
          : ["cancelled", "paid"]
        : !personal && (r.state === "review" || (r.state === "paid" && (!r.cycle || r.ends_ms > Date.now())))
          ? ["refunded"]
          : []
      : kind === "reports" && r.state === "pending" && !personal
        ? ["dismissed", "resolved", "disabled"]
        : [];
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={() => !busy && close()}>
      <DialogTitle>
        {names[kind]}详情 #{r.id}
      </DialogTitle>
      <DialogContent dividers>
        {detailLine("时间", date(r.created_ms))}
        {!personal && detailLine("用户", identity(r))}
        {detailLine("状态", badge(kind, r.state || r.outcome))}
        {kind === "orders" && (
          <>
            {r.payment_code && detailLine("在线支付单号", r.payment_code)}
            {r.state === "review" && (
              <Alert severity="warning">已收到付款，账号权益已变化，未自动发放。请联系管理员核对。</Alert>
            )}
            {r.state === "awaiting" && personal && (
              <Button component={Link} to={"/wallet?payment=" + r.payment_code}>
                核验在线支付
              </Button>
            )}
            {r.cycle ? (
              <>
                {detailLine("套餐", [r.title, r.group_name].filter(Boolean).join(" · "))}
                {detailLine("周期", r.cycle === "month" ? "月付" : "年付")}
                {r.points ? detailLine("支付积分", r.points.toLocaleString()) : detailLine("订单金额", money(r.cents))}
                {!!r.starts_ms && detailLine("购买时段", date(r.starts_ms) + " — " + date(r.ends_ms))}
                {r.instructions && detailLine("权益说明", r.instructions)}
              </>
            ) : (
              <>
                {detailLine("套餐", r.title + " · " + r.gb + " GB")}
                {r.points ? detailLine("支付积分", r.points.toLocaleString()) : detailLine("订单金额", money(r.cents))}
                {r.instructions && detailLine(r.points || r.payment_code ? "权益说明" : "付款说明", r.instructions)}
              </>
            )}
            {r.state === "pending" && personal && (
              <Alert severity="info" sx={{ mt: 2 }}>
                请按说明线下付款并备注订单号 #{r.id}，管理员确认后自动扩容。
              </Alert>
            )}
          </>
        )}
        {kind === "reports" && (
          <>
            {detailLine(
              "分享",
              <a
                href={"/s/" + encodeURIComponent(r.share_code)}
                target="_blank"
                rel="noreferrer"
                style={{ color: "inherit" }}
              >
                {r.target_name} · {r.share_code}
              </a>,
            )}
            {!personal && detailLine("分享者", "用户 #" + r.owner_id)}
            {detailLine("分类", r.reason)}
            {detailLine("举报说明", r.details)}
            {r.reply && detailLine("处理说明", r.reply)}
          </>
        )}
        {kind === "events" && (
          <>
            {detailLine("事件", categories[r.category] + " · " + r.action_name)}
            {detailLine("对象", r.target_id || "—")}
            {detailLine("来源 IP", r.ip)}
          </>
        )}
        {r.operator_id > 0 && (
          <>
            {detailLine("处理时间", date(r.changed_ms))}
            {!personal && detailLine("操作人", "用户 #" + r.operator_id)}
          </>
        )}
        {action && (
          <Stack spacing={2} sx={{ mt: 2 }}>
            <Alert severity="warning">{descriptions[action]}</Alert>
            {kind === "reports" && (
              <TextField
                label="处理说明"
                multiline
                minRows={3}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                inputProps={{ maxLength: 800 }}
                helperText="举报人可见"
              />
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: "wrap", gap: 0.5 }}>
        {action ? (
          <>
            <Button disabled={busy} onClick={() => setAction("")}>
              返回
            </Button>
            <Button
              disabled={busy || (kind === "reports" && !reply.trim())}
              onClick={submit}
              variant="contained"
              color={action === "paid" ? "primary" : "error"}
            >
              确认{action === "paid" ? "已收款" : actions[action]}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={close}>关闭</Button>
            {available.map((a) => (
              <Button
                key={a}
                onClick={() => setAction(a)}
                variant={a === "paid" || a === "disabled" ? "contained" : "text"}
                color={a === "disabled" || a === "refunded" ? "error" : "primary"}
              >
                {actions[a]}
              </Button>
            ))}
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}

export function Records({ kind, personal = false }: { kind: Kind; personal?: boolean }) {
  const dispatch = useAppDispatch();
  const [data, setData] = useState<{ items: Row[]; total: number }>();
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState(false);
  const [selected, setSelected] = useState<Row>();
  const [query, setQuery] = useState("");
  const [state, setState] = useState("");
  const [category, setCategory] = useState("");
  const [range, setRange] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [create, setCreate] = useState(false);
  const refresh = () => setRevision((n) => n + 1);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setErr(false);
    const timer = window.setTimeout(
      () => {
        const params = {
          page,
          q: query.trim(),
          state,
          category,
          start: range ? Date.now() - Number(range) * 86400000 : undefined,
        };
        dispatch(
          send<{ items: Row[]; total: number }>(
            (personal ? "/" : "/admin/") + kind,
            { params, signal: controller.signal },
            { ...defaultOpts, bypassSnackbar: () => true },
          ),
        )
          .then((result) => {
            if (controller.signal.aborted) return;
            if (!result.items.length && page > 1) {
              setPage(1);
              return;
            }
            setData(result);
          })
          .catch(() => {
            if (!controller.signal.aborted) setErr(true);
          })
          .finally(() => {
            if (!controller.signal.aborted) setBusy(false);
          });
      },
      query ? 250 : 0,
    );
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [dispatch, kind, personal, query, state, category, page, range, revision]);
  const titles =
    kind === "orders"
      ? ["订单号", "套餐", "实付"]
      : kind === "events"
        ? ["事件", "对象", "来源 IP"]
        : ["举报编号", "分享内容", "原因"];
  const heading = personal ? "我的" + (kind === "orders" ? "订单" : "举报") : names[kind];
  const add =
    kind === "orders" && !personal ? (
      <Button startIcon={<Add />} variant="contained" disableElevation onClick={() => setCreate(true)}>
        新建套餐
      </Button>
    ) : undefined;
  const body = (
    <>
      {!personal && <PageHeader title={heading} secondaryAction={add} onRefresh={refresh} loading={busy} />}
      {kind === "orders" && !personal && (
        <PlanPanel
          revision={revision}
          personal={personal}
          create={create}
          close={() => setCreate(false)}
          refresh={() => {
            setPage(1);
            setState("");
            setQuery("");
            refresh();
          }}
        />
      )}
      <Stack spacing={2}>
        {personal && kind === "orders" && <Typography variant="h6">我的订单</Typography>}
        <Stack direction="row" sx={{ alignItems: "center", gap: 1.25, flexWrap: "wrap" }}>
          <TextField
            size="small"
            label="搜索"
            placeholder={
              kind === "reports" ? "分享、原因说明或用户" : kind === "events" ? "操作、用户或 IP" : "订单号、套餐或用户"
            }
            inputProps={{ maxLength: 100 }}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            sx={{ flex: "1 1 200px", maxWidth: { sm: 350 } }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <Search fontSize="small" />
                </InputAdornment>
              ),
            }}
          />
          {kind === "events" && (
            <FormControl size="small" sx={{ minWidth: 116 }}>
              <InputLabel shrink>类别</InputLabel>
              <Select
                displayEmpty
                label="类别"
                notched
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(1);
                }}
              >
                <MenuItem value="">全部类别</MenuItem>
                {Object.entries(categories).map(([k, v]) => (
                  <MenuItem key={k} value={k}>
                    {v}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
          <FormControl size="small" sx={{ minWidth: 112 }}>
            <InputLabel shrink>状态</InputLabel>
            <Select
              displayEmpty
              label="状态"
              notched
              value={state}
              onChange={(e) => {
                setState(e.target.value);
                setPage(1);
              }}
            >
              <MenuItem value="">全部状态</MenuItem>
              {options[kind].map((s) => (
                <MenuItem key={s} value={s}>
                  {stateName(kind, s)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 118 }}>
            <InputLabel shrink>时间</InputLabel>
            <Select
              displayEmpty
              label="时间"
              notched
              value={range}
              onChange={(e) => {
                setRange(e.target.value);
                setPage(1);
              }}
            >
              <MenuItem value="">全部时间</MenuItem>
              {["1", "7", "30"].map((d) => (
                <MenuItem key={d} value={d}>
                  近 {d} 天
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          {personal && (
            <Tooltip title="刷新">
              <IconButton aria-label="刷新" onClick={refresh}>
                <Refresh />
              </IconButton>
            </Tooltip>
          )}
        </Stack>
        <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 1.5 }}>
          {busy && <LinearProgress />}
          {err ? (
            <Alert severity="error" action={<Button onClick={refresh}>重试</Button>}>
              加载失败
            </Alert>
          ) : (
            <TableContainer>
              <Table
                sx={{
                  minWidth: 740,
                  "& th": { whiteSpace: "nowrap", bgcolor: "action.hover" },
                  "& td": { overflowWrap: "anywhere", maxWidth: 245 },
                }}
              >
                <TableHead>
                  <TableRow>
                    {[...titles, ...(personal ? [] : ["用户"]), "状态", "时间", ""].map((h) => (
                      <TableCell key={h}>{h}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data?.items.map((r) => (
                    <TableRow hover key={r.id} sx={{ cursor: "pointer" }} onClick={() => setSelected(r)}>
                      {kind === "orders" ? (
                        <>
                          <TableCell>#{r.id}</TableCell>
                          <TableCell>
                            {r.title}
                            <Typography variant="body2" color="text.secondary">
                              {r.cycle
                                ? (r.group_name ? r.group_name + " · " : "") + (r.cycle === "month" ? "月付" : "年付")
                                : r.gb + " GB"}
                            </Typography>
                          </TableCell>
                          <TableCell>{r.points ? r.points.toLocaleString() + " 积分" : money(r.cents)}</TableCell>
                        </>
                      ) : kind === "reports" ? (
                        <>
                          <TableCell>#{r.id}</TableCell>
                          <TableCell>
                            {r.target_name}
                            <Typography variant="body2" color="text.secondary">
                              {r.share_code}
                            </Typography>
                          </TableCell>
                          <TableCell>{r.reason}</TableCell>
                        </>
                      ) : (
                        <>
                          <TableCell>
                            {r.action_name}
                            <Typography variant="body2" color="text.secondary">
                              {categories[r.category]}
                            </Typography>
                          </TableCell>
                          <TableCell>{r.target_id || "—"}</TableCell>
                          <TableCell>{r.ip}</TableCell>
                        </>
                      )}
                      {!personal && <TableCell>{identity(r)}</TableCell>}
                      <TableCell>{badge(kind, r.state || r.outcome)}</TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{date(r.created_ms)}</TableCell>
                      <TableCell align="right">
                        <IconButton size="small" aria-label={"查看详情 #" + r.id} onClick={() => setSelected(r)}>
                          <ArrowForwardIos sx={{ fontSize: 14 }} />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          {!busy && !err && !data?.items.length && (
            <Stack spacing={1} sx={{ py: 6, alignItems: "center", color: "text.secondary" }}>
              <History />
              <Typography variant="body2">
                {query || range || state || category ? "没有匹配的记录" : "暂无" + heading.replace("我的", "")}
              </Typography>
            </Stack>
          )}
          <Stack
            direction="row"
            sx={{ p: 1.5, alignItems: "center", justifyContent: "space-between", borderTop: 1, borderColor: "divider" }}
          >
            <Typography variant="body2" color="text.secondary">
              共 {data?.total ?? 0} 条
            </Typography>
            {!!data && data.total > 15 && (
              <Pagination
                count={Math.ceil(data.total / 15)}
                page={page}
                size="small"
                siblingCount={0}
                onChange={(_, n) => setPage(n)}
              />
            )}
          </Stack>
        </Paper>
      </Stack>
      {selected && (
        <Detail personal={personal} kind={kind} row={selected} close={() => setSelected(undefined)} refresh={refresh} />
      )}
    </>
  );
  return personal ? (
    body
  ) : (
    <PageContainer>
      <Container maxWidth="xl">{body}</Container>
    </PageContainer>
  );
}
const sections = [
  { title: "会员", icon: <WorkspacePremiumOutlined />, path: "/membership" },
  { title: "存储扩容", icon: <StorageOutlined />, path: "/quota" },
  { title: "直链流量", icon: <DataUsageOutlined />, path: "/membership?tab=traffic" },
  { title: "兑换", icon: <ConfirmationNumberOutlined />, path: "/membership?tab=gift" },
  { title: "订单记录", icon: <ReceiptLongOutlined />, path: "/membership?tab=orders" },
];
export const Membership = ({ quota = false }: { quota?: boolean }) => {
  const dispatch = useAppDispatch();
  const [params] = useSearchParams();
  const tab = quota
    ? 1
    : params.get("tab") === "traffic"
      ? 2
      : params.get("tab") === "gift"
        ? 3
        : params.get("tab") === "orders"
          ? 4
          : 0;
  const member = useLoad<Member>("/membership");
  const [revision, setRevision] = useState(0);
  const refresh = () => {
    member.reload();
    setRevision((n) => n + 1);
  };
  useEffect(() => {
    dispatch(updateUserCapacity(0));
  }, [dispatch, revision]);

  return (
    <PageContainer>
      <PageTitle title={"商店 · " + sections[tab].title} />
      <Container maxWidth="lg" sx={{ pb: 5 }}>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          gap={1}
          flexWrap="wrap"
          mb={{ xs: 2, sm: 3 }}
        >
          <Typography variant="h4" component="h1" fontWeight={700}>
            商店
          </Typography>
          <Stack direction="row" alignItems="center" gap={1}>
            {member.value && (
              <>
                <AccountBalanceWalletOutlined sx={{ fontSize: 18, color: "text.secondary" }} />
                <Typography variant="body2">{member.value.balance.toLocaleString()} 积分</Typography>
              </>
            )}
            <Button size="small" component={Link} to="/wallet">
              充值积分
            </Button>
          </Stack>
        </Stack>
        <Tabs
          value={tab}
          variant="scrollable"
          scrollButtons={false}
          aria-label="商店分类"
          sx={{
            borderBottom: 1,
            borderColor: "divider",
            mb: 2.75,
            minHeight: 40,
            "& .MuiTabs-flexContainer, & .MuiTabs-list": { gap: { xs: 0.6, sm: 2.5 } },
            "& .MuiTab-root": {
              minWidth: 0,
              minHeight: 40,
              px: { xs: 0.5, sm: 0.8 },
              py: 1,
              fontSize: { xs: 13, sm: 14 },
            },
            "& .MuiSvgIcon-root": { fontSize: 18, mr: "4px !important", display: { xs: "none", sm: "inline-block" } },
          }}
        >
          {sections.map((s) => (
            <Tab key={s.path} component={Link} to={s.path} label={s.title} icon={s.icon} iconPosition="start" />
          ))}
        </Tabs>
        {member.failed && (
          <Alert severity="error" action={<Button onClick={refresh}>重试</Button>}>
            无法获取账户信息
          </Alert>
        )}
        {tab === 2 ? (
          <TrafficShop balance={member.value?.balance} refresh={refresh} />
        ) : tab === 4 ? (
          <Records kind="orders" personal />
        ) : tab === 3 ? (
          <GiftForm refresh={refresh} />
        ) : (
          <PlanPanel member={member.value} personal quota={quota} revision={revision} refresh={refresh} />
        )}
      </Container>
    </PageContainer>
  );
};

export const Quota = () => <Membership quota />;
export const Orders = () => <Records kind="orders" />;
export const Events = () => <Records kind="events" />;
export const Reports = () => <Records kind="reports" />;
