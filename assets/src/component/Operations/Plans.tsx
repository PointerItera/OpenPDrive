import { useState, useEffect } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { Link } from "react-router-dom";
import SessionManager from "../../session";
import { GroupBS } from "../../session/utils";
import { GroupPermission } from "../../api/user";
import { enqueueSnackbar } from "notistack";
import { send } from "../../api/request";
import { useAppDispatch } from "../../redux/hooks";
import { updateSiteConfig } from "../../redux/thunks/site";
import { money } from "./Records";

type Group = { id: number; name: string; capacity: number };
type Plan = {
  id: number;
  title: string;
  gb: number;
  cents: number;
  points: number;
  instructions: string;
  group_id: number;
  group_name: string;
  capacity: number;
  monthly: number;
  yearly: number;
};
type Member = {
  balance: number;
  extra: number;
  total: number;
  used: number;
  current_group: number;
  can_buy: boolean;
  membership: { group_id: number; group_name: string; expires_ms: number };
};
const amount = (v: number) => v.toLocaleString("zh-CN") + " 积分";
const capacity = (v: number) =>
  v > 0 ? (v / 1073741824).toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + " GB" : "容量按用户组设置";
const time = (v: number) => new Date(v).toLocaleString("zh-CN", { hour12: false });
const validPrice = (v: string) => !v || /^[1-9]\d{0,7}$/.test(v);
export function PlanPanel({
  personal,
  quota = false,
  create = false,
  close,
  refresh,
  revision,
}: {
  personal: boolean;
  quota?: boolean;
  create?: boolean;
  close?: () => void;
  refresh: () => void;
  revision: number;
}) {
  const dispatch = useAppDispatch();
  const [plans, setPlans] = useState<Plan[]>(),
    [groups, setGroups] = useState<Group[]>(),
    [member, setMember] = useState<Member>();
  const [plan, setPlan] = useState<Plan>(),
    [period, setPeriod] = useState<"month" | "year">("month");
  const [pack, setPack] = useState(false);
  const [gb, setGb] = useState("");
  const [cost, setCost] = useState("");
  const [title, setTitle] = useState(""),
    [gid, setGid] = useState(""),
    [monthly, setMonthly] = useState(""),
    [yearly, setYearly] = useState(""),
    [instructions, setInstructions] = useState("");
  const [key, setKey] = useState(""),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    dispatch(send<Plan[]>(personal ? "/plans" : "/admin/plans"))
      .then((v) => {
        if (alive) setPlans(personal ? v.filter((p) => (quota ? p.gb > 0 : !!p.group_id)) : v);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    if (personal)
      dispatch(send<Member>("/membership"))
        .then((v) => {
          if (alive) setMember(v);
        })
        .catch(() => {
          if (alive) setFailed(true);
        });
    if (create)
      dispatch(send<Group[]>("/admin/plan-groups"))
        .then((v) => {
          if (alive) setGroups(v);
        })
        .catch(() => {
          if (alive) setFailed(true);
        });
    return () => {
      alive = false;
    };
  }, [dispatch, personal, quota, create, revision]);
  const valid = !!(
    title.trim() &&
    (pack
      ? gb && cost && validPrice(gb) && Number(gb) <= 1048576 && validPrice(cost)
      : gid && validPrice(monthly) && validPrice(yearly) && (monthly || yearly))
  );
  const active = member?.membership;
  const adminView = personal && GroupBS(SessionManager.currentLoginOrNull()?.user).enabled(GroupPermission.is_admin);
  const price = plan?.points || (plan ? (period === "month" ? plan.monthly : plan.yearly) : 0);
  const insufficient = !!(personal && (plan?.group_id || plan?.points) && member && price > member.balance);
  const reset = () => {
    setPlan(undefined);
    setPack(false);
    close?.();
  };
  const choose = (p: Plan) => {
    setPlan(p);
    setPeriod(p.monthly ? "month" : "year");
    if (personal && (p.group_id || p.points))
      setKey(Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, "0")).join(""));
  };
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let notice = "";
      if (create) {
        await dispatch(
          send("/admin/plans", {
            method: "POST",
            data: {
              title: title.trim(),
              ...(pack
                ? { gb: Number(gb), points: Number(cost) }
                : { group_id: Number(gid), monthly: Number(monthly), yearly: Number(yearly) }),
              instructions: instructions.trim(),
            },
          }),
        );
        setTitle("");
        setGb("");
        setCost("");
        setGid("");
        setMonthly("");
        setYearly("");
        setInstructions("");
        notice = "套餐已上架";
      } else if (plan && !personal) {
        await dispatch(send("/admin/plans/" + plan.id, { method: "DELETE" }));
        notice = "套餐已下架";
      } else if ((plan?.group_id || plan?.points) && member) {
        await dispatch(
          send("/plans/" + plan.id + "/redeem", {
            method: "POST",
            data: {
              cycle: plan.points ? "quota" : period,
              request_id: key,
              points: price,
              expected_expiry: member.membership.expires_ms,
            },
          }),
        );
        notice = plan.points ? "已增加 " + plan.gb + " GB 存储空间" : "已支付 " + amount(price) + "，会员有效期已更新";
        void Promise.resolve(dispatch(updateSiteConfig())).catch(() => {});
      } else if (plan && !plan.group_id) {
        await dispatch(send("/orders/" + plan.id, { method: "POST" }));
        notice = "已下单，请从右上角头像菜单进入「我的订单」查看付款说明";
      } else return;
      enqueueSnackbar(notice, { variant: "success" });
      reset();
      refresh();
    } catch {
      refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box sx={{ mb: 3 }}>
      <Stack direction="row" sx={{ alignItems: "center", gap: 1, mb: 1.5, flexWrap: "wrap" }}>
        <Typography variant="h6" sx={{ flexGrow: 1 }}>
          {quota ? "存储配额" : personal ? "会员套餐" : "在售套餐"}
        </Typography>
        {personal && member && (
          <>
            <Typography variant="body2">余额 {amount(member.balance)}</Typography>
            <Button size="small" component={Link} to="/wallet">
              充值积分
            </Button>
          </>
        )}
      </Stack>
      {quota && member && (
        <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 1.5 }}>
          <Stack direction="row" spacing={1} sx={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <Typography fontWeight={600}>总容量 {capacity(member.total)}</Typography>
            <Typography color="text.secondary" variant="body2">
              已扩容 {member.extra / 1073741824} GB
            </Typography>
          </Stack>
          <LinearProgress
            variant="determinate"
            value={Math.min(100, (member.used / Math.max(member.total, 1)) * 100)}
            sx={{ my: 1.5, height: 6, borderRadius: 3 }}
          />
          <Typography color="text.secondary" variant="body2">
            已使用 {(member.used / 1073741824).toLocaleString("zh-CN", { maximumFractionDigits: 3 }) + " GB"} ·
            扩容包长期有效，可叠加购买，用户组和会员期限保持不变。
          </Typography>
        </Paper>
      )}
      {personal && !quota && !!active?.group_id && (
        <Alert severity="success" sx={{ mb: 1.5 }}>
          {active.group_name} 有效至 {time(active.expires_ms)}。续费从到期日顺延，到期后自动恢复原组。
        </Alert>
      )}
      {failed && (
        <Alert severity="error" action={<Button onClick={refresh}>重试</Button>}>
          无法获取套餐信息
        </Alert>
      )}
      {adminView && plans && (
        <Alert
          severity="info"
          sx={{ mb: 1.5 }}
          action={
            <Button component={Link} to="/admin/payment">
              {plans.length ? "管理套餐" : "去上架"}
            </Button>
          }
        >
          {plans.length
            ? quota
              ? "可在订单管理中上架或下架扩容包。"
              : "管理员可预览套餐，购买请使用普通账号。"
            : quota
              ? "暂无在售扩容包。新建套餐时选择存储配额。"
              : "暂无在售套餐。选择用户组并设置月付或年付积分后，用户即可购买。"}
        </Alert>
      )}
      {!adminView && plans?.length === 0 && (
        <Alert severity="info">
          {quota ? "暂无在售扩容包。" : personal ? "暂无在售套餐。" : "新建套餐后，用户可用积分购买会员或额外空间。"}
        </Alert>
      )}
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,280px),1fr))" }}>
        {plans?.map((p) => {
          const renewing = !!p.group_id && active?.group_id === p.group_id;
          const blocked =
            personal &&
            ((!!p.points && !member) ||
              (!!p.group_id &&
                (!member?.can_buy || (!renewing && (!!active?.group_id || member.current_group === p.group_id)))));
          return (
            <Paper
              key={p.id}
              variant="outlined"
              sx={{ p: 2.3, borderRadius: 1.5, display: "flex", flexDirection: "column", gap: 1.25 }}
            >
              <Stack direction="row" alignItems="center" gap={1}>
                <Typography fontWeight={600} sx={{ overflowWrap: "anywhere", flex: 1 }}>
                  {p.title}
                </Typography>
                <Chip
                  size="small"
                  variant="outlined"
                  label={p.group_id ? p.group_name || "用户组已失效" : p.points ? "长期有效" : "旧版扩容包"}
                />
              </Stack>
              <Typography
                color="text.secondary"
                variant="body2"
                sx={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}
              >
                {p.group_id
                  ? [capacity(p.capacity), p.instructions].filter(Boolean).join(" · ")
                  : ["+" + p.gb + " GB", p.instructions].filter(Boolean).join(" · ")}
              </Typography>
              <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1.5, mt: "auto" }}>
                {!!p.monthly && (
                  <Typography color="primary" fontWeight={600}>
                    {amount(p.monthly)} / 月
                  </Typography>
                )}
                {!!p.yearly && (
                  <Typography color="primary" fontWeight={600}>
                    {amount(p.yearly)} / 年
                  </Typography>
                )}
                {!!p.points && (
                  <Typography color="primary" fontWeight={600}>
                    {amount(p.points)}
                  </Typography>
                )}
                {!p.group_id && !p.points && <Typography>{money(p.cents)}</Typography>}
                <Button
                  sx={{ ml: "auto" }}
                  variant={personal ? "contained" : "text"}
                  size="small"
                  disabled={blocked}
                  onClick={() => choose(p)}
                >
                  {!personal
                    ? "下架"
                    : !p.group_id
                      ? "立即扩容"
                      : renewing
                        ? "续费"
                        : blocked
                          ? "当前组不可购买"
                          : "用积分购买"}
                </Button>
              </Stack>
            </Paper>
          );
        })}
      </Box>
      <Dialog open={create || !!plan} fullWidth maxWidth="xs" onClose={() => !busy && reset()}>
        <DialogTitle>{create ? "新建套餐" : personal ? "确认订单" : "下架套餐？"}</DialogTitle>
        <DialogContent dividers>
          {create ? (
            <Stack spacing={2.5} sx={{ py: 1 }}>
              <TextField
                select
                size="small"
                label="套餐类型"
                value={pack ? "quota" : "group"}
                onChange={(e) => setPack(e.target.value === "quota")}
              >
                <MenuItem value="group">用户组会员</MenuItem>
                <MenuItem value="quota">存储配额</MenuItem>
              </TextField>
              <TextField
                label="套餐名称"
                size="small"
                value={title}
                inputProps={{ maxLength: 80 }}
                onChange={(e) => setTitle(e.target.value)}
              />
              {pack ? (
                <Stack spacing={2}>
                  <TextField
                    size="small"
                    label="增加容量（GB）"
                    value={gb}
                    inputProps={{ inputMode: "numeric", maxLength: 7 }}
                    error={!validPrice(gb) || Number(gb) > 1048576}
                    helperText="填写 1 至 1048576 的整数"
                    onChange={(e) => setGb(e.target.value)}
                  />
                  <TextField
                    size="small"
                    label="所需积分"
                    value={cost}
                    inputProps={{ inputMode: "numeric", maxLength: 8 }}
                    error={!validPrice(cost)}
                    onChange={(e) => setCost(e.target.value)}
                  />
                </Stack>
              ) : (
                <>
                  <TextField
                    select
                    size="small"
                    label="开通用户组"
                    value={gid}
                    onChange={(e) => setGid(e.target.value)}
                    disabled={!groups?.length}
                  >
                    {groups?.length ? (
                      groups.map((g) => (
                        <MenuItem key={g.id} value={String(g.id)}>
                          {g.name} · {capacity(g.capacity)}
                        </MenuItem>
                      ))
                    ) : (
                      <MenuItem disabled value="">
                        暂无可售用户组
                      </MenuItem>
                    )}
                  </TextField>
                  {groups?.length === 0 && (
                    <Alert
                      severity="info"
                      action={
                        <Button component={Link} to="/admin/group">
                          管理用户组
                        </Button>
                      }
                    >
                      请先新建普通会员组，配置其容量和权限。系统组和管理组不能出售。
                    </Alert>
                  )}
                  <Box>
                    <Stack direction="row" spacing={1.5}>
                      <TextField
                        size="small"
                        label="月付积分"
                        inputProps={{ inputMode: "numeric", maxLength: 8 }}
                        value={monthly}
                        error={!validPrice(monthly)}
                        onChange={(e) => setMonthly(e.target.value)}
                      />
                      <TextField
                        size="small"
                        label="年付积分"
                        inputProps={{ inputMode: "numeric", maxLength: 8 }}
                        value={yearly}
                        error={!validPrice(yearly)}
                        onChange={(e) => setYearly(e.target.value)}
                      />
                    </Stack>
                    <Typography variant="caption" color="text.secondary">
                      至少填一项正整数。留空的周期不出售。
                    </Typography>
                  </Box>
                </>
              )}
              <TextField
                multiline
                minRows={2}
                label="权益说明（选填）"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                inputProps={{ maxLength: 800 }}
                helperText={
                  pack ? "一次付费，容量长期叠加，不改变用户组。" : "容量与权限跟随所选用户组，付款后立即生效。"
                }
              />
            </Stack>
          ) : (
            plan && (
              <Stack spacing={2}>
                <Typography fontWeight={600}>
                  {plan.title} ·{" "}
                  {plan.group_id
                    ? plan.group_name
                    : plan.gb + " GB · " + (plan.points ? amount(plan.points) : money(plan.cents))}
                </Typography>
                {!personal ? (
                  <Typography>停止接受新订单，已有订单和会员权益继续有效。</Typography>
                ) : plan.group_id || plan.points ? (
                  <>
                    {!!plan.instructions && (
                      <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                        {plan.instructions}
                      </Typography>
                    )}
                    {plan.points ? (
                      <Typography variant="body2">
                        支付后增加 {plan.gb} GB，长期有效。用户组和会员期限保持不变。
                      </Typography>
                    ) : (
                      <>
                        <Stack direction="row" gap={1}>
                          {!!plan.monthly && (
                            <Button
                              fullWidth
                              variant={period === "month" ? "contained" : "outlined"}
                              onClick={() => setPeriod("month")}
                              disabled={busy}
                            >
                              月付 · {amount(plan.monthly)}
                            </Button>
                          )}
                          {!!plan.yearly && (
                            <Button
                              fullWidth
                              variant={period === "year" ? "contained" : "outlined"}
                              onClick={() => setPeriod("year")}
                              disabled={busy}
                            >
                              年付 · {amount(plan.yearly)}
                            </Button>
                          )}
                        </Stack>
                        <Typography variant="body2">
                          {active?.expires_ms ? "从 " + time(active.expires_ms) + " 顺延" : "支付后立即开通"}
                          {period === "month" ? "一个月" : "一年"}，到期恢复原用户组，不自动扣款。
                        </Typography>
                      </>
                    )}
                    {insufficient ? (
                      <Alert severity="warning">积分不足，还差 {amount(price - (member?.balance ?? 0))}。</Alert>
                    ) : (
                      <Typography>支付后余额 {amount((member?.balance ?? 0) - price)}</Typography>
                    )}
                  </>
                ) : (
                  <>
                    <Typography>{plan.instructions}</Typography>
                    <Alert severity="info">请线下付款，管理员确认后扩容。</Alert>
                  </>
                )}
              </Stack>
            )
          )}
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={reset}>
            取消
          </Button>
          {insufficient ? (
            <Button variant="contained" component={Link} to="/wallet">
              去充值
            </Button>
          ) : (
            <Button
              variant="contained"
              disabled={busy || (create && !valid)}
              onClick={submit}
              color={!create && !personal ? "error" : "primary"}
            >
              {create
                ? "上架套餐"
                : !personal
                  ? "确认下架"
                  : plan?.group_id || plan?.points
                    ? "支付 " + amount(price)
                    : "提交订单"}
            </Button>
          )}
        </DialogActions>
      </Dialog>
    </Box>
  );
}
