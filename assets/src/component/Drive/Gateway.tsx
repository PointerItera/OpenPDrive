import { SharingAdmin } from "./Sharing";
import { SponsorAdmin } from "./SponsorAdmin";
import { ReferralAdmin } from "./Referrals";
import { CheckInAdmin } from "./CheckInAdmin";
import { SpeedAdmin, GiftAdmin } from "./Speed";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Shell, Entry, Ledger, useAPI, useLoad, row, Card, Run, success, Wait } from "./Shared";
import { Backups, Backup, AssistantOptions } from "./AIGateway";
import { AssistantStyle } from "./AssistantIcon";
type Config = {
  Backups: Backup[] | null;
  Assistant: AssistantStyle;
  Base: string;
  Model: string;
  Keys: string[];
  Creator: string;
  Token: string;
  Plan: string;
  Payment: string;
  Rate: number;
  Limit: number;
  Cents: number;
  Points: number;
  AI: boolean;
  Pay: boolean;
};

function paymentFields(v: Config, hasSavedToken: boolean) {
  const errors: Partial<Record<keyof Config, string>> = {};
  const payment = v.Payment.trim();
  let linked = "";
  let converted = false;
  if (payment || v.Pay) {
    try {
      const url = new URL(payment);
      const legacy = ["ifdian.net", "afdian.net"].includes(url.host);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.hash ||
        (url.host !== "afdian.com" && !(legacy && /^\/order\/create\/?$/.test(url.pathname)))
      ) {
        errors.Payment = "请粘贴爱发电 HTTPS 方案链接，或留空用方案 ID 生成。";
      } else if (url.searchParams.getAll("plan_id").length > 1) {
        errors.Payment = "链接含有多个 plan_id，请只保留一个。";
      } else {
        linked = url.searchParams.get("plan_id")?.trim() ?? "";
        converted = legacy;
      }
    } catch {
      if (payment) errors.Payment = "请输入完整的 HTTPS 方案链接。";
    }
  }
  const plan =
    v.Plan.trim()
      .replace(/^plan_id=/, "")
      .trim() || linked;
  if (v.Pay) {
    if (!v.Creator.trim()) errors.Creator = "请填写爱发电开发者后台的 user_id。";
    if (!v.Token.trim() && !hasSavedToken) errors.Token = "请填写该创作者的 API Token。";
    if (!/^[a-zA-Z0-9_-]{1,96}$/.test(plan)) errors.Plan = "请填写方案 ID，或粘贴带 plan_id 的方案链接。";
    else if (linked && linked !== plan) errors.Plan = "方案 ID 与链接不一致。清空此项即可采用链接中的 ID。";
    if (!Number.isInteger(v.Cents) || v.Cents < 1 || v.Cents > 10000000)
      errors.Cents = "请填写 1 到 10000000 之间的整数。";
    if (!Number.isInteger(v.Points) || v.Points < 1 || v.Points > 10000000)
      errors.Points = "请填写 1 到 10000000 之间的整数。";
  }
  return { errors, plan, linked, converted };
}
type Admin = { config: Config; keys: number; token: boolean; ledger: Entry[]; featured: string };
type Pool = { ID: number; Weight: number }[];
type Storage = {
  policies: { id: number; name: string; type: string }[];
  groups: { id: number; name: string; pool: Pool }[];
  pins: { ID: number; Path: string; Policy: number }[];
};
export function Locations({ admin = false }: { admin?: boolean }) {
  const path = admin ? "/admin/drive/storage" : "/drive/storage";
  const state = useLoad<Storage>(path),
    api = useAPI();
  const [group, setGroup] = useState<number>();
  const [pool, setPool] = useState<Pool>();
  const [folder, setFolder] = useState("/");
  const [policy, setPolicy] = useState(0);
  const [file, changeFile] = useState("");
  if (!state.value) return <Wait state={state} />;
  const { groups, policies, pins } = state.value;
  const active = groups.find((g) => g.id === group) ?? groups[0];
  const selected = pool ?? active?.pool ?? [];
  return admin ? (
    <Card title="存储策略池" sub="按用户组分配新上传。权重 1 和 3 对应约 25% 和 75%。全部取消后使用该组原有策略。">
      <TextField
        select
        label="用户组"
        value={active?.id ?? ""}
        onChange={(e) => {
          setGroup(+e.target.value);
          setPool(undefined);
        }}
      >
        {groups.map((g) => (
          <MenuItem key={g.id} value={g.id}>
            {g.name}
          </MenuItem>
        ))}
      </TextField>
      {policies.map((p) => {
        const w = selected.find((i) => i.ID === p.id);
        return (
          <Stack direction="row" key={p.id} alignItems="center">
            <FormControlLabel
              sx={{ flex: 1 }}
              label={p.name + " · " + p.type}
              control={
                <Checkbox
                  checked={!!w}
                  onChange={() => setPool(w ? selected.filter((i) => i !== w) : [...selected, { ID: p.id, Weight: 1 }])}
                />
              }
            />
            {w && (
              <TextField
                size="small"
                label="权重"
                sx={{ width: 110 }}
                type="number"
                value={w.Weight}
                onChange={(e) => setPool(selected.map((x) => (x === w ? { ...x, Weight: +e.target.value } : x)))}
              />
            )}
          </Stack>
        );
      })}
      <Run
        on={async () => {
          await api(path, { Group: active.id, Pool: selected }, "PUT");
          success("已更新存储策略");
          setPool(undefined);
          state.reload();
        }}
      >
        保存策略池
      </Run>
    </Card>
  ) : (
    <Card title="目录存储位置" sub="子目录继承最近一层设置。新上传使用所选策略，已有文件保留原位置。">
      {policies.length > 0 ? (
        <>
          <TextField label="网盘目录" value={folder} onChange={(e) => setFolder(e.target.value)} />
          <TextField label="存储位置" select value={policy} onChange={(e) => setPolicy(+e.target.value)}>
            <MenuItem value={0}>请选择</MenuItem>
            {policies.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.name}
              </MenuItem>
            ))}
          </TextField>
          <Run
            disabled={!policy}
            on={async () => {
              await api(path, { Path: folder, Policy: policy }, "PUT");
              state.reload();
            }}
          >
            指定目录
          </Run>
          <TextField
            label="迁移已有文件（完整网盘路径）"
            value={file}
            onChange={(e) => changeFile(e.target.value)}
            helperText="在上方所选存储位置写入新版本。旧版本按原版本保留规则处理，需要足够的可用空间。"
          />
          <Run
            disabled={!policy || !file}
            secondary
            on={async () => {
              if (confirm("将 " + file + " 的当前内容迁移到所选位置？")) {
                await api(path + "?move=1", { Path: file, Policy: policy }, "PUT");
                success("已迁移当前版本");
                changeFile("");
              }
            }}
          >
            迁移文件
          </Run>
        </>
      ) : (
        <Alert severity="info">当前使用用户组的默认存储。管理员开启策略池后可指定目录。</Alert>
      )}
      {pins.map((p) => (
        <Stack key={p.ID} direction="row" alignItems="center" spacing={2}>
          <Typography sx={{ flex: 1 }}>
            {p.Path} · {policies.find((x) => x.id === p.Policy)?.name ?? "已停用"}
          </Typography>
          <Run
            secondary
            on={async () => {
              await api(path, { ...p, Policy: 0 }, "PUT");
              state.reload();
            }}
          >
            取消指定
          </Run>
        </Stack>
      ))}
    </Card>
  );
}
function Settings({ a, tab, refresh }: { a: Admin; tab: number; refresh: () => void }) {
  const api = useAPI();
  const [v, set] = useState(a.config);
  const [keys, change] = useState("");
  const splitKeys = (text: string) =>
    text
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
  const [featured, pin] = useState(a.featured ? location.origin + "/join/" + a.featured : "");
  const [email, user] = useState(""),
    [reason, note] = useState(""),
    [amount, n] = useState(0);
  const hasSavedToken = a.token && v.Creator.trim() === a.config.Creator.trim();
  const payment = paymentFields(v, hasSavedToken);
  const field = (key: keyof Config, label: string, type = "text", hint?: string) => (
    <TextField
      fullWidth
      autoComplete="off"
      label={label}
      type={type}
      error={v.Pay && !!payment.errors[key]}
      helperText={(v.Pay && payment.errors[key]) || hint}
      value={v[key]}
      onChange={(e) => set({ ...v, [key]: type === "number" ? +e.target.value : e.target.value })}
    />
  );
  const save = (
    <Run
      disabled={tab === 1 && v.Pay && Object.keys(payment.errors).length > 0}
      on={async () => {
        await api(
          "/admin/drive?section=" + (tab === 1 ? "payment" : "ai"),
          {
            ...v,
            Plan: tab === 1 && v.Pay ? payment.plan : v.Plan,
            Keys: splitKeys(keys),
            Backups: (v.Backups ?? []).map(({ ID, Base, Model, Disabled, draft }) => ({
              ID,
              Base,
              Model,
              Disabled,
              Keys: splitKeys(draft ?? ""),
            })),
          },
          "PUT",
        );
        success("已保存配置");
        refresh();
      }}
    >
      保存设置
    </Run>
  );
  if (tab === 0)
    return (
      <Card title="AI 网关" sub="主线路不可用时按顺序切换备用线路。每条线路独立轮换密钥，支持 Chat Completions。">
        <FormControlLabel
          control={<Switch checked={v.AI} onChange={(e) => set({ ...v, AI: e.target.checked })} />}
          label="开放资料问答和智能整理"
        />
        <Typography fontWeight={600}>主线路</Typography>
        {field("Base", "上游 API 地址，含 /v1")}
        {field("Model", "模型 ID")}
        <TextField
          label="更新上游密钥池"
          multiline
          minRows={3}
          value={keys}
          onChange={(e) => change(e.target.value)}
          helperText={"已保存 " + a.keys + " 个密钥。每行一个，留空保留原池，更换地址需重新填写。"}
          sx={{ "& textarea": { WebkitTextSecurity: "disc" } }}
        />
        <Backups lines={v.Backups ?? []} change={(Backups) => set({ ...v, Backups })} />
        <Stack {...row}>
          {field("Rate", "每千 tokens 积分", "number")}
          {field("Limit", "每次预留与扣费上限", "number")}
        </Stack>
        <Alert severity="info">仅按成功线路返回的总用量计费，向上取整。全部失败则退回预留积分。</Alert>
        <AssistantOptions value={v.Assistant} change={(Assistant) => set({ ...v, Assistant })} />
        {save}
      </Card>
    );
  if (tab === 1)
    return (
      <Card title="爱发电充值" sub="绑定一个固定金额方案。用户把专属充值码填入爱发电订单留言，系统核单后入账。">
        <FormControlLabel
          control={<Switch checked={v.Pay} onChange={(e) => set({ ...v, Pay: e.target.checked })} />}
          label="开放充值"
        />
        {field("Creator", "创作者 user_id")}
        {field("Token", hasSavedToken ? "API Token 已保存，留空保留" : "API Token", "password")}
        {field(
          "Payment",
          "爱发电方案链接",
          "text",
          payment.converted
            ? "保存时将订单链接转换为 https://afdian.com/order/create，充值码会自动填入留言。"
            : "可粘贴包含 plan_id 的完整链接，或留空用方案 ID 生成。",
        )}
        {field(
          "Plan",
          "爱发电方案 ID",
          "text",
          payment.plan && (payment.linked || v.Plan !== payment.plan)
            ? "已识别方案 ID · " + payment.plan
            : "可直接粘贴 plan_id=…，链接已含 ID 时可留空。",
        )}
        <Stack {...row}>
          {field(
            "Cents",
            "实付金额（分）",
            "number",
            "核单金额 ¥" + (v.Cents / 100).toFixed(2) + "，需与订单实付一致。",
          )}
          {field("Points", "到账积分", "number")}
        </Stack>
        <TextField
          label="Webhook 地址"
          value={location.origin + "/api/v4/drive/afdian"}
          InputProps={{ readOnly: true }}
          helperText="正式部署后请使用公网 HTTPS 地址。仅在本地测试时可通过订单号核验。"
        />
        {save}
      </Card>
    );
  if (tab === 2)
    return (
      <>
        <Card title="调整用户积分" sub="填写正数发放积分，负数扣除积分。每笔调整都将写入流水。">
          <Stack {...row}>
            <TextField fullWidth label="用户邮箱" value={email} onChange={(e) => user(e.target.value)} />
            <TextField label="积分变动" type="number" value={amount} onChange={(e) => n(+e.target.value)} />
          </Stack>
          <TextField label="调整原因" value={reason} onChange={(e) => note(e.target.value)} />
          <Run
            disabled={!email || !amount || !reason}
            on={async () => {
              if (!confirm("确认调整 " + email + " 的积分 " + amount + "？")) return;
              await api("/admin/drive/adjust", {
                Email: email,
                Reason: reason,
                Delta: amount,
                Request: crypto.randomUUID(),
              });
              success("调整已入账");
              refresh();
            }}
          >
            确认调整
          </Run>
        </Card>
        <CheckInAdmin />
        <GiftAdmin />
        <Ledger admin items={a.ledger} />
      </>
    );
  if (tab === 4)
    return (
      <Card
        title="网站置顶分享"
        sub="所有用户都能在收集与协作中看到此链接。仅支持自己创建的免费公开只读链接，留空取消。"
      >
        <TextField value={featured} onChange={(e) => pin(e.target.value)} label="分享链接" />
        <Run
          on={async () => {
            await api("/admin/drive/featured", { Code: featured.trim().split("/").pop() }, "PUT");
            success("已更新置顶分享");
            refresh();
          }}
        >
          保存
        </Run>
      </Card>
    );
  return <Locations admin />;
}
export function Gateway() {
  const state = useLoad<Admin>("/admin/drive");
  return (
    <Shell
      title="OpenPDrive 控制台"
      tabs={[
        "AI 网关",
        "爱发电支付",
        "积分管理",
        "存储策略",
        "置顶分享",
        "在线支付",
        "分享与直链",
        "赞助榜",
        "邀请奖励",
      ]}
    >
      {(tab) =>
        tab === 8 ? (
          <ReferralAdmin />
        ) : tab === 7 ? (
          <SponsorAdmin />
        ) : tab === 6 ? (
          <SharingAdmin />
        ) : tab === 5 ? (
          <SpeedAdmin />
        ) : state.value ? (
          <Settings key={tab} a={state.value} tab={tab} refresh={state.reload} />
        ) : (
          <Wait state={state} />
        )
      }
    </Shell>
  );
}
