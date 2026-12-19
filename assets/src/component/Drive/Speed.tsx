import { useState } from "react";
import { Alert, Box, Button, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from "@mui/material";
import { Link, useSearchParams } from "react-router-dom";
import { Card, Run, row, success, useAPI, useLoad, Wait } from "./Shared";

type Config = {
  Enabled: boolean;
  PID: string;
  Key: string;
  Site: string;
  Channel: string;
  Rate: number;
  Minimum: number;
};
type Settings = { config: Config; saved: boolean };
type TopUp = { GB: number; Code: string; Cents: number; Points: number; Time: number; Paid: boolean };
type Info = { enabled: boolean; rate: number; minimum: number; channel: string; orders: TopUp[] };
const path = "/admin/drive/speed";
const channels: Record<string, string> = { auto: "平台收银台", alipay: "支付宝", wxpay: "微信支付" };
const yuan = (cents: number) => (cents / 100).toFixed(2);
const cents = (v: string) => (/^\d{1,5}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : 0);

export function SpeedAdmin() {
  const state = useLoad<Settings>(path);
  return state.value ? <EditSpeed initial={state.value} refresh={state.reload} /> : <Wait state={state} />;
}
function EditSpeed({ initial, refresh }: { initial: Settings; refresh: () => void }) {
  const api = useAPI();
  const [v, set] = useState({
    ...initial.config,
    Site: initial.config.Site || (location.protocol === "https:" ? location.origin : ""),
  });
  const [min, setMin] = useState(yuan(v.Minimum));
  const keep = initial.saved && v.PID === initial.config.PID;
  return (
    <Card title="SpeedOnline · V1" sub="用户在线充值积分后，可在商店购买会员和扩容包。">
      <FormControlLabel
        control={<Switch checked={v.Enabled} onChange={(_, Enabled) => set({ ...v, Enabled })} />}
        label="开放在线充值"
      />
      <Stack {...row}>
        <TextField
          fullWidth
          label="商户 PID"
          value={v.PID}
          autoComplete="off"
          onChange={(e) => set({ ...v, PID: e.target.value.trim() })}
        />
        <TextField
          fullWidth
          label={keep ? "V1 密钥已保存，留空保留" : "V1 商户密钥 KEY"}
          type="password"
          autoComplete="new-password"
          value={v.Key}
          onChange={(e) => set({ ...v, Key: e.target.value })}
        />
      </Stack>
      <TextField
        label="本站公网地址"
        placeholder="https://cloud.ctspace.xyz"
        value={v.Site}
        onChange={(e) => set({ ...v, Site: e.target.value })}
        helperText="填写云盘的 HTTPS 地址，付款时自动提交回调地址。"
      />
      <TextField select label="支付方式" value={v.Channel} onChange={(e) => set({ ...v, Channel: e.target.value })}>
        {Object.entries(channels).map(([key, label]) => (
          <MenuItem key={key} value={key}>
            {label}
          </MenuItem>
        ))}
      </TextField>
      <Stack {...row}>
        <TextField
          fullWidth
          label="每元到账积分"
          value={v.Rate || ""}
          inputProps={{ inputMode: "numeric", maxLength: 6 }}
          onChange={(e) => {
            if (/^\d*$/.test(e.target.value)) set({ ...v, Rate: Number(e.target.value) });
          }}
        />
        <TextField
          fullWidth
          label="最低充值金额（元）"
          value={min}
          inputProps={{ inputMode: "decimal" }}
          onChange={(e) => setMin(e.target.value)}
        />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        按分计价，积分向下取整。关闭充值后，已有订单仍可到账。切换商户前请先核对待支付订单。
      </Typography>
      <Stack direction="row" gap={2}>
        <Run
          disabled={!cents(min) || !v.Rate}
          on={async () => {
            await api(path, { ...v, Minimum: cents(min) }, "PUT");
            success("在线支付设置已保存");
            refresh();
          }}
        >
          保存设置
        </Run>
        <Button href="https://dash.speedonline.cc/doc_old.html" target="_blank" rel="noreferrer">
          V1 接口文档
        </Button>
      </Stack>
    </Card>
  );
}
export function GiftAdmin() {
  const api = useAPI();
  const [value, set] = useState(""),
    [code, show] = useState("");
  return (
    <Card title="积分兑换码" sub="每个兑换码可使用一次，生成后请及时复制保存。">
      {code ? (
        <>
          <TextField label="兑换码" value={code} InputProps={{ readOnly: true }} />
          <Stack {...row}>
            <Run
              on={async () => {
                await navigator.clipboard.writeText(code);
                success("兑换码已复制");
              }}
            >
              复制兑换码
            </Run>
            <Button onClick={() => show("")}>继续生成</Button>
          </Stack>
        </>
      ) : (
        <Stack {...row}>
          <TextField
            size="small"
            label="兑换积分"
            value={value}
            inputProps={{ inputMode: "numeric", maxLength: 8 }}
            onChange={(e) => set(e.target.value)}
          />
          <Run
            disabled={!/^[1-9]\d*$/.test(value) || Number(value) > 10000000}
            on={async () => show(await api<string>("/admin/drive/gift", { Points: Number(value) }))}
          >
            生成兑换码
          </Run>
        </Stack>
      )}
    </Card>
  );
}
export function GiftForm({ refresh }: { refresh: () => void }) {
  const [code, set] = useState("");
  const api = useAPI();
  return (
    <Box sx={{ maxWidth: 560 }}>
      <Card title="兑换积分" sub="输入 32 位兑换码，积分将存入当前账号。">
        <TextField label="兑换码" value={code} onChange={(e) => set(e.target.value.trim())} />
        <Run
          disabled={!/^[a-f0-9]{32}$/i.test(code)}
          on={async () => {
            const points = await api<number>("/drive/gift", { Code: code });
            set("");
            success("已到账 " + points + " 积分");
            refresh();
          }}
        >
          立即兑换
        </Run>
      </Card>
    </Box>
  );
}

export type Checkout = { action: string; fields: Record<string, string> };
export function submitForm({ action, fields }: Checkout) {
  if (action !== "https://dash.speedonline.cc/submit.php") throw new Error("支付地址无效");
  const form = document.createElement("form");
  form.method = "post";
  form.action = action;
  form.acceptCharset = "UTF-8";
  for (const [name, value] of Object.entries(fields)) {
    const field = document.createElement("input");
    field.type = "hidden";
    field.name = name;
    field.value = value;
    form.appendChild(field);
  }
  document.body.appendChild(form);
  form.submit();
  form.remove();
}

function CheckoutForm({ info }: { info: Info }) {
  const [params] = useSearchParams();
  const need = Number(params.get("need"));
  const suggested = Number.isSafeInteger(need) && need > 0 ? Math.ceil((need * 100) / info.rate) : 1000;
  const [value, set] = useState(yuan(Math.max(info.minimum, Math.min(1000000, suggested))));
  const cost = cents(value),
    points = Math.floor((cost * info.rate) / 100);
  const valid = cost >= info.minimum && cost <= 1000000 && points >= 1 && points <= 10000000;
  const api = useAPI();
  return (
    <Card title="在线充值" sub={channels[info.channel] + " · 每元 " + info.rate + " 积分，最低 ¥" + yuan(info.minimum)}>
      {need > 0 && (
        <Typography variant="body2">还差 {need.toLocaleString()} 积分。到账后请返回商店确认购买。</Typography>
      )}
      <Stack direction="row" gap={1} flexWrap="wrap">
        {[500, 1000, 2000, 5000, 10000]
          .filter((n) => n >= info.minimum)
          .map((n) => (
            <Button key={n} variant={n === cost ? "contained" : "outlined"} onClick={() => set(yuan(n))}>
              ¥{n / 100}
            </Button>
          ))}
      </Stack>
      <Stack {...row} alignItems={{ sm: "center" }}>
        <TextField
          label="充值金额（元）"
          size="small"
          value={value}
          onChange={(e) => set(e.target.value)}
          inputProps={{ inputMode: "decimal", maxLength: 8 }}
          error={!valid}
          helperText={!valid ? "金额最多两位小数，单次上限 1 万元及 1000 万积分" : undefined}
        />
        <Typography fontWeight={600}>{valid ? "到账 " + points.toLocaleString() + " 积分" : "请调整金额"}</Typography>
      </Stack>
      <Run
        disabled={!valid}
        on={async () =>
          submitForm(await api<Checkout>("/drive/speed", { Cents: cost, Points: points, Channel: info.channel }))
        }
      >
        {valid ? "支付 ¥" + yuan(cost) : "前往支付"}
      </Run>
    </Card>
  );
}

export function SpeedWallet({ refresh, other }: { refresh: () => void; other: boolean }) {
  const state = useLoad<Info>("/drive/speed");
  const api = useAPI();
  const [params] = useSearchParams();
  const returned = params.get("payment");
  const info = state.value;
  if (!info) return <Wait state={state} />;
  const latest = info.orders.find((o) => o.Code === returned);
  const verify = async (code: string) => {
    const points = await api<number | { GB: number }>("/drive/speed/check", { Code: code });
    success(typeof points === "number" ? "已确认到账 " + points + " 积分" : points.GB + " GiB 直链流量已到账");
    state.reload();
    refresh();
  };
  return (
    <>
      {returned && (
        <Alert
          severity={latest?.Paid ? "success" : "info"}
          action={
            latest?.Paid ? (
              <Button component={Link} to={latest.GB ? "/membership?tab=traffic" : "/membership"}>
                返回商店
              </Button>
            ) : (
              <Run on={() => verify(returned)}>核验到账</Run>
            )
          }
        >
          {latest?.Paid
            ? latest.GB
              ? latest.GB + " GiB 直链流量已到账"
              : latest.Points + " 积分已到账"
            : "等待支付确认，已付款请勿重复支付。"}
        </Alert>
      )}
      {info.enabled ? (
        <CheckoutForm info={info} />
      ) : (
        !other && <Alert severity="info">在线充值暂未开放，可到商店使用兑换码。</Alert>
      )}
      {!!info.orders.length && (
        <Card title="在线支付记录" sub="最近 20 笔订单">
          {info.orders.map((o) => (
            <Stack key={o.Code} direction="row" alignItems="center" gap={1}>
              <Box sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                <Typography>
                  ¥{yuan(o.Cents)} · {o.GB ? o.GB + " GiB 直链流量" : o.Points.toLocaleString() + " 积分"}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {new Date(o.Time).toLocaleString()} · {o.Code}
                </Typography>
              </Box>
              {o.Paid ? (
                <Typography variant="body2" color="success.main">
                  已到账
                </Typography>
              ) : (
                <Run secondary on={() => verify(o.Code)}>
                  核验订单
                </Run>
              )}
            </Stack>
          ))}
        </Card>
      )}
    </>
  );
}
