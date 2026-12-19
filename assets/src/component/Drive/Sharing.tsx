import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Divider,
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Link } from "react-router-dom";
import { enqueueSnackbar } from "notistack";
import SessionManager from "../../session";
import { sizeToString } from "../../util";
import { Card, Run, row, success, useAPI, useLoad, Wait } from "./Shared";
import { submitForm, type Checkout } from "./Speed";

type Policy = { Review: boolean; Meter: boolean; GB: number; Points: number; Cents: number };
type Purchase = { Ref: string; GB: number; Points: number; Cents: number; Time: number };
type Balance = {
  policy: Policy;
  channel: string;
  account: { Available: number; Purchased: number; Orders: Purchase[] };
};
type Entry = { ID: number; Parent: number; Name: string; Size: number; Folder: boolean };
type Review = {
  Root: number;
  Owner: number;
  State: string;
  Reason: string;
  Revision: number;
  Digest: string;
  Name: string;
  Size: number;
  Count: number;
  Actor: number;
  Files?: Entry[];
};
const config = "/admin/drive/sharing",
  queue = "/admin/drive/reviews",
  shop = "/membership?tab=traffic";
const labels: Record<string, string> = {
  pending: "待审核",
  approved: "已通过",
  rejected: "已驳回",
  blocked: "暂不可审",
};
const cost = (n: number) => "¥" + (n / 100).toFixed(2);
const bytes = (n: number) => (n < 1024 ? n + " B" : sizeToString(n));
function Settings({ initial, refresh }: { initial: Policy; refresh: () => void }) {
  const [p, set] = useState(initial),
    api = useAPI();
  return (
    <Card title="分享与直链" sub="审核和流量计费可分别开启。新设置保存后立即生效。">
      <Box>
        <FormControlLabel
          control={<Switch checked={p.Review} onChange={(_, Review) => set({ ...p, Review })} />}
          label="分享文件需人工审核"
        />
        <Typography variant="body2" color="text.secondary">
          适用于普通分享、公开只读协作和永久直链。文件被替换或目录内容变化后需重新审核。
        </Typography>
      </Box>
      {p.Review && !initial.Review && (
        <Alert severity="warning">已有链接也会受限。建议先在下方审核现有文件，再开启此项。</Alert>
      )}
      {!p.Review && initial.Review && <Alert severity="warning">关闭后，待审和已驳回的链接也会恢复访问。</Alert>}
      <Divider />
      <Box>
        <FormControlLabel
          control={<Switch checked={p.Meter} onChange={(_, Meter) => set({ ...p, Meter })} />}
          label="按下载流量扣减发布者的直链额度"
        />
        <Typography variant="body2" color="text.secondary">
          开启后永久直链和免费公开协作下载需要足够流量。普通分享下载、定向协作和匿名收集不扣流量。
        </Typography>
      </Box>
      <Stack {...row}>
        {(["GB", "Points", "Cents"] as const).map((k) => (
          <TextField
            key={k}
            fullWidth
            size="small"
            type="number"
            label={{ GB: "每包容量（GiB）", Points: "积分价格", Cents: "人民币价格（分）" }[k]}
            value={p[k] || ""}
            placeholder="0"
            onChange={(e) => set({ ...p, [k]: Number(e.target.value) })}
            slotProps={{ htmlInput: { min: k === "GB" ? 1 : 0, step: 1 } }}
          />
        ))}
      </Stack>
      <Typography variant="body2" color="text.secondary">
        价格填 0 关闭对应支付方式。人民币购买使用「在线支付」配置，直接到账流量。
        {p.Cents > 0 ? "当前每包 " + cost(p.Cents) + "。" : ""}
      </Typography>
      <Run
        disabled={!p.GB || (p.Meter && !p.Points && !p.Cents)}
        on={async () => {
          await api(config, p, "PUT");
          success("分享与直链设置已保存");
          refresh();
        }}
      >
        保存设置
      </Run>
    </Card>
  );
}
function Inspect({ item, close, refresh }: { item: Review; close: () => void; refresh: () => void }) {
  const state = useLoad<Review>(queue + "/" + item.Root),
    v = state.value,
    api = useAPI();
  const [reason, set] = useState("");
  const [busy, setBusy] = useState(false);
  const decide = async (State: string) => {
    if (!v || busy) return;
    setBusy(true);
    try {
      await api(queue, { Root: v.Root, Revision: v.Revision, Digest: v.Digest, State, Reason: reason });
      success("已更新审核结果");
      close();
      refresh();
    } finally {
      setBusy(false);
    }
  };
  const entries = new Map(v?.Files?.map((f) => [f.ID, f]));
  const path = (f: Entry) => {
    let out = f.Name,
      parent = entries.get(f.Parent);
    while (parent && parent.ID !== v?.Root) {
      out = parent.Name + "/" + out;
      parent = entries.get(parent.Parent);
    }
    return out;
  };
  const download = async (f: Entry) => {
    if (!v) return;
    const r = await fetch("/api/v4" + queue + "/" + v.Root + "?file=" + f.ID + "&digest=" + v.Digest, {
      headers: { Authorization: "Bearer " + (await SessionManager.getAccessToken()) },
    });
    if (!r.ok || !r.headers.has("Content-Disposition")) {
      enqueueSnackbar("文件有变，请重新查看", { variant: "error" });
      return;
    }
    const a = document.createElement("a");
    a.download = f.Name;
    a.href = URL.createObjectURL(await r.blob());
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={close}>
      <DialogTitle sx={{ overflowWrap: "anywhere" }}>{item.Name}</DialogTitle>
      <DialogContent dividers>
        {!v ? (
          <Wait state={state} />
        ) : (
          <Stack spacing={2}>
            <Typography variant="body2">
              用户 #{v.Owner} · {labels[v.State]} · {bytes(v.Size)}
              {v.Actor ? " · 审核人 #" + v.Actor : ""}
            </Typography>
            {v.Reason && <Alert severity="warning">{v.Reason}</Alert>}
            {v.Files?.map((f) => (
              <Stack key={f.ID} direction="row" gap={1} alignItems="center">
                <Box sx={{ flex: 1, overflowWrap: "anywhere" }}>
                  {path(f)}
                  {f.Folder ? "/" : " · " + bytes(f.Size)}
                </Box>
                {!f.Folder && (
                  <Run secondary on={() => download(f)}>
                    下载核对
                  </Run>
                )}
              </Stack>
            ))}
            <TextField
              label="驳回原因（发布者可见）"
              multiline
              minRows={2}
              value={reason}
              onChange={(e) => set(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 160 } }}
            />
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: "wrap", gap: 1 }}>
        <Button disabled={busy} onClick={close}>
          关闭
        </Button>
        {v && v.State !== "blocked" && (
          <>
            {v.State !== "pending" && (
              <Run disabled={busy} secondary on={() => decide("pending")}>
                撤回结论
              </Run>
            )}
            <Run secondary disabled={busy || !reason.trim()} on={() => decide("rejected")}>
              驳回
            </Run>
            <Run disabled={busy || v.State === "approved"} on={() => decide("approved")}>
              通过
            </Run>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
export function SharingAdmin() {
  const settings = useLoad<Policy>(config),
    [page, setPage] = useState(0),
    [item, select] = useState<Review>();
  const list = useLoad<Review[]>(queue + "?page=" + page);
  return (
    <>
      {settings.value ? <Settings initial={settings.value} refresh={settings.reload} /> : <Wait state={settings} />}
      <Card title="分享审核" sub="以分享的文件或目录为单位，同一文件的多个链接共用审核结果。可在启用审核前提前处理。">
        {!list.value ? (
          <Wait state={list} />
        ) : list.value.length === 0 ? (
          <Typography color="text.secondary">当前没有分享文件</Typography>
        ) : (
          list.value.slice(0, 20).map((r) => (
            <Stack key={r.Root} direction="row" alignItems="center" gap={1}>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography noWrap fontWeight={500}>
                  {r.Name}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  用户 #{r.Owner} · {bytes(r.Size)} · {r.Count} 项
                </Typography>
              </Box>
              <Chip
                label={labels[r.State]}
                size="small"
                color={r.State === "approved" ? "success" : r.State === "pending" ? "warning" : "default"}
              />
              <Button onClick={() => select(r)}>{r.State === "pending" ? "审核" : "查看"}</Button>
            </Stack>
          ))
        )}
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Button onClick={list.reload}>刷新</Button>
          <Box>
            <Button disabled={!page} onClick={() => setPage(page - 1)}>
              上一页
            </Button>
            {page + 1}
            <Button disabled={(list.value?.length ?? 0) <= 20} onClick={() => setPage(page + 1)}>
              下一页
            </Button>
          </Box>
        </Stack>
        {item && <Inspect item={item} close={() => select(undefined)} refresh={list.reload} />}
      </Card>
    </>
  );
}

export function LinkNotice({ close }: { close: () => void }) {
  const { value: v } = useLoad<Balance>("/drive/traffic");
  if (!v || (!v.policy.Meter && !v.policy.Review)) return null;
  return (
    <Alert
      sx={{ mb: 1.5 }}
      severity={v.policy.Meter && !v.account.Available ? "warning" : "info"}
      action={
        v.policy.Meter ? (
          <Button onClick={close} component={Link} to={shop}>
            购买流量
          </Button>
        ) : undefined
      }
    >
      {v.policy.Review ? "文件通过审核后可访问。" : ""}
      {v.policy.Meter ? "直链剩余 " + bytes(v.account.Available) : ""}
    </Alert>
  );
}

export function TrafficShop({ refresh, balance }: { refresh: () => void; balance?: number }) {
  const state = useLoad<Balance>("/drive/traffic"),
    api = useAPI();
  const [request, set] = useState("");
  const v = state.value;
  if (!v) return <Wait state={state} />;
  const { policy: p, account: a, channel } = v;
  return (
    <Stack spacing={2}>
      <Card
        title={"剩余流量 " + bytes(a.Available)}
        sub={"累计购买 " + bytes(a.Purchased) + " · 已使用及传输中 " + bytes(a.Purchased - a.Available)}
      >
        <Typography variant="body2">
          永久直链和免费公开协作下载按传输量从发布者账户扣除。访客无需付款，普通分享下载不扣流量。流量包长期有效，可叠加。
        </Typography>
        {!p.Meter ? (
          <Alert severity="info">本站当前未开启直链计费。</Alert>
        ) : (
          <>
            <Divider />
            <Typography variant="h5" fontWeight={650}>
              {p.GB} GiB 直链流量包
            </Typography>
            <Stack {...row}>
              {p.Points > 0 &&
                (balance !== undefined && balance < p.Points ? (
                  <Button component={Link} to={"/wallet?need=" + (p.Points - balance)} variant="outlined">
                    还差 {p.Points - balance} 积分，去充值
                  </Button>
                ) : (
                  <Button
                    variant="contained"
                    onClick={() =>
                      set(
                        Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
                          n.toString(16).padStart(2, "0"),
                        ).join(""),
                      )
                    }
                  >
                    {p.Points} 积分购买
                  </Button>
                ))}
              {p.Cents > 0 && channel && (
                <Run
                  secondary={p.Points > 0}
                  on={async () =>
                    submitForm(await api<Checkout>("/drive/speed", { GB: p.GB, Cents: p.Cents, Channel: channel }))
                  }
                >
                  {cost(p.Cents)} 在线购买
                </Run>
              )}
              {!channel && !p.Points && <Alert severity="info">在线支付暂未开放</Alert>}
            </Stack>
            <Dialog open={!!request} onClose={() => set("")}>
              <DialogTitle>确认购买直链流量包</DialogTitle>
              <DialogContent>
                将扣除 {p.Points} 积分，增加 {p.GB} GiB 直链流量。
              </DialogContent>
              <DialogActions>
                <Button onClick={() => set("")}>取消</Button>
                <Run
                  on={async () => {
                    await api("/drive/traffic", { GB: p.GB, Points: p.Points, Request: request });
                    set("");
                    success("流量已到账");
                    state.reload();
                    refresh();
                  }}
                >
                  确认购买
                </Run>
              </DialogActions>
            </Dialog>
          </>
        )}
      </Card>
      {a.Orders.length > 0 && (
        <Card title="流量购买记录" sub="最近 30 笔已到账订单">
          {a.Orders.map((o) => (
            <Stack key={o.Ref} direction="row" alignItems="center" gap={1}>
              <Box flex={1}>
                <Typography>+{o.GB} GiB</Typography>
                <Typography variant="caption" color="text.secondary">
                  {new Date(o.Time).toLocaleString()}
                </Typography>
              </Box>
              {o.Cents ? cost(o.Cents) : o.Points + " 积分"}
            </Stack>
          ))}
        </Card>
      )}
    </Stack>
  );
}
