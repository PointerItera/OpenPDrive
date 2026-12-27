import { CheckRounded, EditOutlined, ScheduleRounded } from "@mui/icons-material";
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
  Radio,
  RadioGroup,
  FormControlLabel,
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
import { amount, money, PlanPrice, quote, type PrimaryPrice } from "./PlanPrice";
import { submitForm, type Checkout } from "../Drive/Speed";

type Group = { id: number; name: string; capacity: number };
type Plan = {
  id: number;
  revision: number;
  title: string;
  gb: number;
  cents: number;
  points: number;
  instructions: string;
  group_id: number;
  group_name: string;
  capacity: number;
  monthly_cents: number;
  yearly_cents: number;
  quota_cents: number;
  primary_price?: PrimaryPrice;
  channel?: string;
  monthly: number;
  yearly: number;
};
export type Member = {
  balance: number;
  extra: number;
  total: number;
  used: number;
  current_group: number;
  can_buy: boolean;
  membership: { group_id: number; group_name: string; expires_ms: number };
};
const capacity = (v: number) =>
  v > 0 ? (v / 1073741824).toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + " GB" : "容量按用户组设置";
const time = (v: number) => new Date(v).toLocaleString("zh-CN", { hour12: false });
const validPrice = (v: string) => !v || /^[1-9]\d{0,7}$/.test(v);
const cents = (v: string) => (/^\d{1,6}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : 0);
const asYuan = (v: number) => (v ? (v / 100).toFixed(2) : "");
export function PlanPanel({
  member,
  personal,
  quota = false,
  create = false,
  close,
  refresh,
  revision,
}: {
  member?: Member;
  personal: boolean;
  quota?: boolean;
  create?: boolean;
  close?: () => void;
  refresh: () => void;
  revision: number;
}) {
  const dispatch = useAppDispatch();
  const [plans, setPlans] = useState<Plan[]>(),
    [groups, setGroups] = useState<Group[]>();
  const [plan, setPlan] = useState<Plan>(),
    [period, setPeriod] = useState<"month" | "year">("month");
  const [editing, setEditing] = useState<Plan>();
  const editorOpen = create || !!editing;
  const legacy = !!editing?.cents;
  const [pack, setPack] = useState(false);
  const [gb, setGb] = useState("");
  const [cost, setCost] = useState("");
  const [monthYuan, setMonthYuan] = useState(""),
    [yearYuan, setYearYuan] = useState(""),
    [packYuan, setPackYuan] = useState("");
  const [method, setMethod] = useState<"points" | "api">("points");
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
    return () => {
      alive = false;
    };
  }, [dispatch, personal, quota, revision]);
  useEffect(() => {
    if (!editorOpen || pack) return;
    let alive = true;
    setGroups(undefined);
    dispatch(send<Group[]>("/admin/plan-groups"))
      .then((v) => {
        if (alive) setGroups(v);
      })
      .catch(() => {
        if (alive) setGroups([]);
      });
    return () => {
      alive = false;
    };
  }, [dispatch, editorOpen, pack, revision]);
  const validCost = legacy ? cents(cost) > 0 : validPrice(cost);
  const validYuan = (v: string) => !v || cents(v) > 0;
  const groupAvailable = groups?.some((g) => String(g.id) === gid);
  const valid = !!(
    title.trim() &&
    (pack
      ? gb && validPrice(gb) && Number(gb) <= 1048576 && validCost && validYuan(packYuan) && (cost || packYuan)
      : groupAvailable &&
        validPrice(monthly) &&
        validPrice(yearly) &&
        validYuan(monthYuan) &&
        validYuan(yearYuan) &&
        (monthly || yearly || monthYuan || yearYuan))
  );
  const active = member?.membership;
  const adminView = personal && GroupBS(SessionManager.currentLoginOrNull()?.user).enabled(GroupPermission.is_admin);
  const price = plan?.points || (plan ? (period === "month" ? plan.monthly : plan.yearly) : 0);
  const onlinePrice = plan?.quota_cents || (period === "month" ? plan?.monthly_cents : plan?.yearly_cents) || 0;
  const direct = !!onlinePrice && (!price || method === "api");
  const insufficient = !!(personal && !direct && member && price > member.balance);
  const reset = () => {
    setPlan(undefined);
    setEditing(undefined);
    setPack(false);
    setTitle("");
    setGb("");
    setCost("");
    setMonthYuan("");
    setYearYuan("");
    setPackYuan("");
    setMethod("points");
    setGid("");
    setMonthly("");
    setYearly("");
    setInstructions("");
    close?.();
  };
  const edit = (p: Plan) => {
    setEditing(p);
    setPack(p.gb > 0);
    setTitle(p.title);
    setGb(p.gb ? String(p.gb) : "");
    setCost(p.cents ? (p.cents / 100).toFixed(2) : p.points ? String(p.points) : "");
    setMonthYuan(asYuan(p.monthly_cents));
    setYearYuan(asYuan(p.yearly_cents));
    setPackYuan(asYuan(p.quota_cents));
    setGid(p.group_id ? String(p.group_id) : "");
    setMonthly(p.monthly ? String(p.monthly) : "");
    setYearly(p.yearly ? String(p.yearly) : "");
    setInstructions(p.instructions);
  };
  const choose = (p: Plan) => {
    setPlan(p);
    setPeriod(p.monthly || p.monthly_cents ? "month" : "year");
    const firstPoints = p.group_id ? (p.monthly || p.monthly_cents ? p.monthly : p.yearly) : p.points;
    setMethod(member && member.balance < firstPoints ? "api" : "points");
    if (personal && !p.cents)
      setKey(Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, "0")).join(""));
  };
  const submit = async () => {
    if (busy || (editorOpen && !valid)) return;
    setBusy(true);
    try {
      let notice = "";
      if (editorOpen) {
        await dispatch(
          send(editing ? "/admin/plans/" + editing.id : "/admin/plans", {
            method: editing ? "PUT" : "POST",
            data: {
              revision: editing?.revision,
              title: title.trim(),
              ...(pack
                ? {
                    gb: Number(gb),
                    ...(legacy
                      ? { cents: Math.round(Number(cost) * 100) }
                      : { points: Number(cost), quota_cents: cents(packYuan) }),
                  }
                : {
                    group_id: Number(gid),
                    monthly: Number(monthly),
                    yearly: Number(yearly),
                    monthly_cents: cents(monthYuan),
                    yearly_cents: cents(yearYuan),
                  }),
              instructions: instructions.trim(),
            },
          }),
        );
        notice = editing ? "套餐已更新" : "套餐已上架";
      } else if (plan && !personal) {
        await dispatch(send("/admin/plans/" + plan.id, { method: "DELETE" }));
        notice = "套餐已下架";
      } else if (plan && member && direct) {
        const result = await dispatch(
          send<Checkout>("/drive/speed", {
            method: "POST",
            data: {
              plan_id: plan.id,
              cycle: plan.gb ? "quota" : period,
              request_id: key,
              revision: plan.revision,
              expected_expiry: member.membership.expires_ms,
              Channel: plan.channel,
              Cents: onlinePrice,
            },
          }),
        );
        submitForm(result);
        reset();
        return;
      } else if ((plan?.group_id || plan?.points) && member) {
        await dispatch(
          send("/plans/" + plan.id + "/redeem", {
            method: "POST",
            data: {
              cycle: plan.points ? "quota" : period,
              request_id: key,
              revision: plan.revision,
              points: price,
              expected_expiry: member.membership.expires_ms,
            },
          }),
        );
        notice = plan.points ? "已增加 " + plan.gb + " GB 存储空间" : "已支付 " + amount(price) + "，会员有效期已更新";
        void Promise.resolve(dispatch(updateSiteConfig())).catch(() => {});
      } else if (plan && !plan.group_id) {
        await dispatch(send("/orders/" + plan.id, { method: "POST", data: { revision: plan.revision } }));
        notice = "已下单，请从右上角头像菜单进入「我的订单」查看付款说明";
      } else return;
      enqueueSnackbar(notice, { variant: "success" });
      reset();
      refresh();
    } catch {
      if (personal && plan) reset();
      refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box sx={{ mb: 3 }}>
      {!personal && (
        <Typography variant="h6" mb={2}>
          在售套餐
        </Typography>
      )}
      {!plans && !failed && <LinearProgress />}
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
              ? "可在订单管理中编辑在售扩容包。"
              : "管理员可预览套餐，购买请使用普通账号。"
            : quota
              ? "暂无在售扩容包。新建套餐时选择存储配额。"
              : "暂无在售套餐。选择用户组并设置月付或年付价格后，用户即可购买。"}
        </Alert>
      )}
      {!adminView && plans?.length === 0 && (
        <Alert severity="info">
          {quota
            ? "暂无在售扩容包。"
            : personal
              ? "暂无在售套餐。"
              : "上架套餐后，用户可按商店设置购买会员或额外空间。"}
        </Alert>
      )}
      <Box
        sx={{
          display: "grid",
          gap: 2,
          gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,285px),1fr))",
          ...(personal && {
            gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "repeat(2,minmax(0,1fr))", lg: "repeat(3,minmax(0,1fr))" },
          }),
        }}
      >
        {plans?.map((p) => {
          const renewing = !!p.group_id && active?.group_id === p.group_id;
          const blocked =
            personal &&
            ((!p.cents && !member) ||
              (!!p.group_id &&
                (!member?.can_buy || (!renewing && (!!active?.group_id || member.current_group === p.group_id)))));
          const hasMonth = !!(p.monthly || p.monthly_cents);
          const fee = p.group_id ? (hasMonth ? p.monthly : p.yearly) : p.points;
          const cash = p.group_id ? (hasMonth ? p.monthly_cents : p.yearly_cents) : p.quota_cents;
          const badge = renewing ? "当前会员" : p.group_id ? p.group_name : !p.cents ? "长期有效" : "线下付款";
          const details =
            p.instructions
              ?.split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean) ?? [];
          const benefits = p.group_id
            ? [capacity(p.capacity) + (p.capacity ? " 存储空间" : ""), ...details]
            : ["增加 " + p.gb + " GB 存储空间", ...(!p.cents ? ["可叠加购买，保留当前用户组"] : []), ...details];
          return (
            <Paper
              key={p.id}
              variant="outlined"
              sx={{
                position: "relative",
                display: "flex",
                flexDirection: "column",
                borderRadius: "12px",
                p: 1,
                bgcolor: "transparent",
                minWidth: 0,
                transition: "border-color .18s",
                "&:hover": { borderColor: "primary.main" },
                ...(renewing && { borderColor: "primary.main" }),
              }}
            >
              <Chip
                size="small"
                color="primary"
                label={badge || "用户组已失效"}
                sx={{ position: "absolute", top: -10, right: 12, maxWidth: "70%", height: 21, fontSize: 12 }}
              />
              <Stack sx={{ mx: 1, mt: 1.5, mb: 2.5, flex: 1, overflowWrap: "anywhere" }}>
                <Typography variant="h6" fontWeight={600} lineHeight={1.4}>
                  {p.title}
                </Typography>
                <Box mt={1}>
                  <PlanPrice
                    primary={p.primary_price}
                    points={fee}
                    cents={cash || p.cents}
                    cycle={p.group_id ? (hasMonth ? "month" : "year") : "quota"}
                    yearlyPoints={p.yearly}
                    yearlyCents={p.yearly_cents}
                  />
                </Box>
                <Stack spacing={1} sx={{ borderTop: 1, borderColor: "divider", mt: 2.2, pt: 2 }}>
                  {benefits.map((s, i) => (
                    <Stack key={i} direction="row" alignItems="flex-start" gap={0.9}>
                      {!/^(✅|❌|⚠|✔|✖)/u.test(s) && (
                        <CheckRounded sx={{ fontSize: 18, mt: "2px", color: "success.main" }} />
                      )}
                      <Typography variant="body2" lineHeight={1.6}>
                        {s}
                      </Typography>
                    </Stack>
                  ))}
                  {!!p.group_id && (
                    <Stack direction="row" gap={0.9} color="text.secondary">
                      <ScheduleRounded sx={{ fontSize: 17, mt: "2px" }} />
                      <Typography variant="body2">到期恢复原用户组，不自动续费</Typography>
                    </Stack>
                  )}
                </Stack>
              </Stack>
              {personal ? (
                <Button
                  fullWidth
                  disableElevation
                  sx={{ borderRadius: "9px", minHeight: 38 }}
                  variant="contained"
                  disabled={blocked}
                  onClick={() => choose(p)}
                >
                  {blocked ? "当前组不可购买" : renewing ? "立即续费" : p.group_id ? "立即购买" : "立即扩容"}
                </Button>
              ) : (
                <Stack direction="row" spacing={1}>
                  <Button
                    variant="outlined"
                    startIcon={<EditOutlined />}
                    onClick={() => edit(p)}
                    sx={{ flex: 1, borderRadius: "9px" }}
                  >
                    编辑
                  </Button>
                  <Button color="error" onClick={() => choose(p)}>
                    下架
                  </Button>
                </Stack>
              )}
            </Paper>
          );
        })}
      </Box>
      <Dialog open={editorOpen || !!plan} fullWidth maxWidth="xs" onClose={() => !busy && reset()}>
        <DialogTitle>{editing ? "编辑套餐" : create ? "新建套餐" : personal ? "确认订单" : "下架套餐？"}</DialogTitle>
        <DialogContent dividers>
          {editorOpen ? (
            <Stack spacing={2.5} sx={{ py: 1 }}>
              {editing ? (
                <Alert severity="info">修改仅对新订单生效，已购权益和历史订单保留原有内容。</Alert>
              ) : (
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
              )}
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
                    label={legacy ? "线下价格（元）" : "所需积分（可选）"}
                    value={cost}
                    inputProps={{ inputMode: legacy ? "decimal" : "numeric", maxLength: legacy ? 9 : 8 }}
                    error={!validCost}
                    onChange={(e) => setCost(e.target.value)}
                  />
                  {!legacy && (
                    <TextField
                      size="small"
                      label="在线价格（元）"
                      value={packYuan}
                      onChange={(e) => setPackYuan(e.target.value)}
                      error={!validYuan(packYuan)}
                      inputProps={{ inputMode: "decimal", maxLength: 9 }}
                      helperText="至少填一种价格，在线支付最多两位小数。"
                    />
                  )}
                </Stack>
              ) : (
                <>
                  <TextField
                    select
                    size="small"
                    label="开通用户组"
                    value={groupAvailable ? gid : ""}
                    error={!!gid && !!groups && !groupAvailable}
                    helperText={!!gid && !!groups && !groupAvailable ? "原用户组已不可售，请重新选择" : undefined}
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
                    <Stack direction="row" spacing={1.5} mt={2}>
                      <TextField
                        size="small"
                        label="月付（元）"
                        value={monthYuan}
                        error={!validYuan(monthYuan)}
                        onChange={(e) => setMonthYuan(e.target.value)}
                        inputProps={{ inputMode: "decimal", maxLength: 9 }}
                      />
                      <TextField
                        size="small"
                        label="年付（元）"
                        value={yearYuan}
                        error={!validYuan(yearYuan)}
                        onChange={(e) => setYearYuan(e.target.value)}
                        inputProps={{ inputMode: "decimal", maxLength: 9 }}
                      />
                    </Stack>
                    <Typography variant="caption" color="text.secondary">
                      至少填一项，留空表示不提供该方式或周期。积分填正整数，金额最多两位小数。
                    </Typography>
                  </Box>
                </>
              )}
              {!legacy && (
                <Typography variant="caption" color="text.secondary">
                  商店将按「控制台 → 在线支付」的全局支付方式过滤价格，没有可用价格的套餐会隐藏。
                </Typography>
              )}
              <TextField
                multiline
                minRows={2}
                label="权益说明（选填）"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                inputProps={{ maxLength: 800 }}
                helperText={
                  legacy
                    ? "保留原有线下付款方式。"
                    : pack
                      ? "一次付费，容量长期叠加，不改变用户组。"
                      : "容量与权限跟随所选用户组，付款后立即生效。每行填写一项权益。"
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
                    : plan.gb +
                      " GB · " +
                      (plan.cents ? money(plan.cents) : quote(plan.points, plan.quota_cents, plan.primary_price))}
                </Typography>
                {!personal ? (
                  <Typography>停止接受新订单，已有订单和会员权益继续有效。</Typography>
                ) : !plan.cents ? (
                  <>
                    {!!plan.instructions && (
                      <Typography variant="body2" sx={{ overflowWrap: "anywhere", whiteSpace: "pre-line" }}>
                        {plan.instructions}
                      </Typography>
                    )}
                    {plan.gb ? (
                      <Typography variant="body2">
                        支付后增加 {plan.gb} GB，长期有效。用户组和会员期限保持不变。
                      </Typography>
                    ) : (
                      <>
                        <Stack direction="row" gap={1}>
                          {!!(plan.monthly || plan.monthly_cents) && (
                            <Button
                              fullWidth
                              variant={period === "month" ? "contained" : "outlined"}
                              onClick={() => setPeriod("month")}
                              disabled={busy}
                            >
                              月付
                            </Button>
                          )}
                          {!!(plan.yearly || plan.yearly_cents) && (
                            <Button
                              fullWidth
                              variant={period === "year" ? "contained" : "outlined"}
                              onClick={() => setPeriod("year")}
                              disabled={busy}
                            >
                              年付
                            </Button>
                          )}
                        </Stack>
                        <Typography variant="body2">
                          {active?.expires_ms ? "从 " + time(active.expires_ms) + " 顺延" : "支付后立即开通"}
                          {period === "month" ? "一个月" : "一年"}，到期恢复原用户组，不自动扣款。
                        </Typography>
                      </>
                    )}
                    <RadioGroup
                      aria-label="支付方式"
                      sx={{ gap: 1 }}
                      value={direct ? "api" : "points"}
                      onChange={(e) => setMethod(e.target.value === "api" ? "api" : "points")}
                    >
                      {(
                        [
                          ["points", "积分支付", price && amount(price)],
                          ["api", "在线支付", onlinePrice && money(onlinePrice)],
                        ] as const
                      ).map(([key, label, value]) => {
                        if (!value) return null;
                        const selected = direct === (key === "api");
                        return (
                          <FormControlLabel
                            key={key}
                            value={key}
                            disabled={busy}
                            control={<Radio size="small" />}
                            sx={{
                              m: 0,
                              py: 0.6,
                              pl: 0.3,
                              pr: 1.8,
                              border: 1,
                              borderRadius: "12px",
                              borderColor: selected ? "primary.main" : "divider",
                              bgcolor: selected ? "action.selected" : undefined,
                              "& .MuiFormControlLabel-label": { flex: 1 },
                              "&:hover": { borderColor: "primary.main" },
                            }}
                            label={
                              <Stack
                                direction="row"
                                alignItems="center"
                                justifyContent="space-between"
                                gap={1}
                                flexWrap="wrap"
                              >
                                <Typography variant="body2">{label}</Typography>
                                <Typography
                                  fontWeight={600}
                                  fontSize={15}
                                  color={selected ? "primary" : "text.primary"}
                                >
                                  {value}
                                </Typography>
                              </Stack>
                            }
                          />
                        );
                      })}
                    </RadioGroup>
                    {direct ? (
                      <Alert severity="info">前往收银台直接付款，不扣积分。付款后可在「我的订单」查看状态。</Alert>
                    ) : insufficient ? (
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
            <Button variant="contained" component={Link} to={"/wallet?need=" + (price - (member?.balance ?? 0))}>
              去充值
            </Button>
          ) : (
            <Button
              variant="contained"
              disabled={busy || (editorOpen && !valid)}
              onClick={submit}
              color={!editorOpen && !personal ? "error" : "primary"}
            >
              {editing
                ? "保存修改"
                : create
                  ? "上架套餐"
                  : !personal
                    ? "确认下架"
                    : direct
                      ? "去支付 " + money(onlinePrice)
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
