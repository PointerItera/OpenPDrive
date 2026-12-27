import { SpeedWallet } from "./Speed";
import { ReferralPanel } from "./Referrals";
import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { Link, useSearchParams } from "react-router-dom";
import { Card, Wallet, Run, Ledger, row, useAPI, useLoad, Shell, success, Wait } from "./Shared";
import { Locations } from "./Gateway";
import { FolderSharedOutlined, InboxOutlined, ContentCopy } from "@mui/icons-material";
type Code = { code: string; url: string; points: number; cents: number };
export function Credits() {
  const state = useLoad<Wallet>("/drive/wallet");
  const [code, save] = useState<Code>(),
    [trade, set] = useState("");
  const api = useAPI(),
    v = state.value;
  return (
    <Shell title="我的积分" tabs={["余额与充值", "收支明细", "邀请好友"]}>
      {(tab) =>
        tab === 2 ? (
          <ReferralPanel />
        ) : !v ? (
          <Wait state={state} />
        ) : tab ? (
          <Ledger items={v.ledger} />
        ) : (
          <>
            <Card
              title="可用积分"
              sub={
                v.ai
                  ? "AI 每千 tokens " + v.rate + " 积分，每次最多 " + v.limit + " 积分"
                  : "可用于购买用户组套餐、解锁付费分享和使用 AI 服务"
              }
            >
              <Stack direction="row" flexWrap="wrap" alignItems="center" gap={2}>
                <Typography color="primary" variant="h3" fontWeight={600}>
                  {v.balance}
                </Typography>
                <Button onClick={state.reload}>刷新余额</Button>
                <Button variant="outlined" component={Link} to="/membership">
                  购买会员套餐
                </Button>
              </Stack>
            </Card>
            <SpeedWallet refresh={state.reload} other={v.pay} />
            {v.pay && (
              <Card title="爱发电充值">
                <>
                  <Typography>
                    ¥{(v.cents / 100).toFixed(2)} · {v.points} 积分
                  </Typography>
                  {!code ? (
                    <Run on={async () => save(await api<Code>("/drive/charge", {}))}>获取充值码</Run>
                  ) : (
                    <>
                      <Alert severity="info">
                        请完整复制充值码到订单留言，核对实付 ¥{(code.cents / 100).toFixed(2)}，到账 {code.points}{" "}
                        积分。付款后刷新余额即可。
                      </Alert>
                      <TextField value={code.code} InputProps={{ readOnly: true }} />
                      <Stack {...row}>
                        <Run
                          secondary
                          on={async () => {
                            await navigator.clipboard.writeText(code.code);
                            success("已复制充值码");
                          }}
                        >
                          复制充值码
                        </Run>
                        <Button variant="contained" href={code.url} target="_blank" rel="noreferrer">
                          前往爱发电
                        </Button>
                      </Stack>
                    </>
                  )}
                  <TextField
                    label="已付款未到账？输入爱发电订单号"
                    value={trade}
                    onChange={(e) => set(e.target.value)}
                  />
                  <Run
                    secondary
                    disabled={!trade}
                    on={async () => {
                      await api("/drive/verify", { Trade: trade.trim() });
                      set("");
                      save(undefined);
                      success("订单核验通过");
                      state.reload();
                    }}
                  >
                    核验订单
                  </Run>
                </>
              </Card>
            )}
          </>
        )
      }
    </Shell>
  );
}
type Room = {
  ReviewState?: string;
  ReviewReason?: string;
  Pinned: boolean;
  Title: string;
  Code: string;
  Mode: string;
  Folder: string;
  Remaining: number;
  Expires: number;
  Owner: number;
  Member: number;
  Price: number;
};
const modes: Record<string, string> = { collect: "匿名收集", read: "只读分享", write: "可编辑", manage: "可管理" };
function Rooms() {
  const api = useAPI(),
    state = useLoad<{ items: Room[]; uid: number }>("/drive/rooms");
  const [v, set] = useState({ Title: "", Folder: "", Email: "", Mode: "collect", Count: 100, Days: 7, Price: 0 });
  const [newLink, link] = useState("");
  const collecting = v.Mode === "collect";
  const field = (k: keyof typeof v, label: string) => (
    <TextField
      fullWidth
      type={typeof v[k] === "number" ? "number" : "text"}
      label={label}
      value={v[k]}
      onChange={(e) => set({ ...v, [k]: typeof v[k] === "number" ? +e.target.value : e.target.value })}
    />
  );
  return (
    <>
      <Card
        title="创建链接"
        sub={
          collecting
            ? "对方无需登录，提交后无法浏览或修改任何文件。每个文件最多 32 MB。"
            : "使用已有文件或目录。编辑者能上传、重命名和替换文件，管理者还能将文件移入回收站。"
        }
      >
        <Stack {...row}>
          <TextField
            fullWidth
            select
            value={v.Mode}
            label="访问权限"
            onChange={(e) => set({ ...v, Mode: e.target.value })}
          >
            {Object.entries(modes).map(([k, label]) => (
              <MenuItem value={k} key={k}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          {field("Title", "链接标题")}
        </Stack>
        <TextField
          fullWidth
          label={collecting ? "收集目录（留空自动创建）" : "个人网盘路径"}
          placeholder={collecting ? "/文件收集/本周作业" : "/团队资料"}
          value={v.Folder}
          onChange={(e) => set({ ...v, Folder: e.target.value })}
        />
        {!collecting && field("Email", v.Mode === "read" ? "指定成员邮箱（留空为持链接可读）" : "指定成员邮箱")}
        <Stack {...row}>
          {field("Days", "有效天数")}
          {v.Mode !== "read" && field("Count", "新增文件上限")}
          {!collecting && field("Price", "解锁积分（0 为免费）")}
        </Stack>
        <Run
          disabled={!v.Title.trim() || (!collecting && !v.Folder)}
          on={async () => {
            const r = await api<Room>("/drive/rooms", { ...v, Folder: v.Folder || "/文件收集/" + v.Title.trim() });
            link(location.origin + "/join/" + r.Code);
            state.reload();
            success("链接已创建");
          }}
        >
          创建{collecting ? "收集" : "协作"}链接
        </Run>
        {newLink && (
          <TextField
            value={newLink}
            label="新链接"
            InputProps={{
              readOnly: true,
              endAdornment: (
                <Button onClick={() => navigator.clipboard.writeText(newLink).then(() => success("已复制"))}>
                  复制
                </Button>
              ),
            }}
          />
        )}
      </Card>
      <Card title="我的链接与邀请">
        {!state.value ? (
          <Wait state={state} />
        ) : !state.value.items.length ? (
          <Typography variant="body2" color="text.secondary">
            发起的收集、协作邀请和已解锁的分享将在这里显示。
          </Typography>
        ) : (
          state.value.items.map((r) => {
            const mine = r.Owner === state.value?.uid;
            return (
              <Box key={r.Code} sx={{ borderTop: 1, borderColor: "divider", pt: 2 }}>
                <Stack direction="row" gap={1} alignItems="center">
                  {r.Mode === "collect" ? <InboxOutlined color="primary" /> : <FolderSharedOutlined color="primary" />}
                  <Typography fontWeight={600} sx={{ overflowWrap: "anywhere" }}>
                    {r.Title}
                  </Typography>
                  <Chip size="small" label={modes[r.Mode]} />
                  {r.ReviewState && (
                    <Chip
                      size="small"
                      label={
                        r.ReviewState === "approved"
                          ? "已通过"
                          : r.ReviewState === "pending"
                            ? "待审核"
                            : r.ReviewReason || "未通过"
                      }
                    />
                  )}
                  {r.Pinned && <Chip size="small" color="primary" label="网站置顶" />}
                </Stack>
                <Typography
                  display="block"
                  color="text.secondary"
                  variant="caption"
                  my={1}
                  sx={{ overflowWrap: "anywhere" }}
                >
                  {r.Folder || "来自用户 #" + r.Owner} · {new Date(r.Expires).toLocaleDateString()} 到期{" "}
                  {r.Price > 0 && " · " + r.Price + " 积分"} {r.Mode !== "read" && " · 剩余 " + r.Remaining + " 份"}
                </Typography>
                <Stack direction="row" flexWrap="wrap" gap={1}>
                  <Button component={Link} to={"/join/" + r.Code}>
                    打开
                  </Button>
                  <Button
                    startIcon={<ContentCopy />}
                    onClick={() =>
                      navigator.clipboard
                        .writeText(location.origin + "/join/" + r.Code)
                        .then(() => success("链接已复制"))
                    }
                  >
                    复制链接
                  </Button>
                  {mine && r.Mode === "collect" && (
                    <Button component={Link} to={"/drive?tab=1&folder=" + encodeURIComponent(r.Folder)}>
                      AI 整理
                    </Button>
                  )}
                  {mine && (
                    <Button
                      color="error"
                      onClick={async () => {
                        if (!confirm("停止该链接的访问？已收到的文件会保留。")) return;
                        await api("/drive/rooms/" + r.Code, undefined, "DELETE");
                        link("");
                        state.reload();
                      }}
                    >
                      停用
                    </Button>
                  )}
                </Stack>
              </Box>
            );
          })
        )}
      </Card>
    </>
  );
}
type Sorted = { Name: string; Category: string; ID: number; skip?: boolean };
function Organizer() {
  const [q] = useSearchParams();
  const [folder, set] = useState(q.get("folder") ?? "/文件收集"),
    [rule, change] = useState("按主题和提交者分类，相同类别使用同一个文件夹名。");
  const [excerpt, toggle] = useState(false),
    [items, show] = useState<Sorted[]>([]),
    [message, say] = useState("");
  const wallet = useLoad<Wallet>("/drive/wallet"),
    api = useAPI();
  const selected = items.filter((i) => !i.skip);
  return (
    <>
      <Card title="AI 智能整理" sub="每次整理当前目录的首批文件，最多 40 份。AI 只给出建议，确认后才会移入子目录。">
        <TextField
          label="个人网盘目录"
          value={folder}
          onChange={(e) => {
            set(e.target.value);
            show([]);
            say("");
          }}
        />
        <TextField multiline minRows={2} label="整理要求" value={rule} onChange={(e) => change(e.target.value)} />
        <FormControlLabel
          label="同时发送 TXT、Markdown 和 CSV 的开头 400 字节"
          control={<Checkbox checked={excerpt} onChange={(e) => toggle(e.target.checked)} />}
        />
        {wallet.value && (
          <Alert severity="info">
            {wallet.value.ai
              ? "将文件名和整理要求发送给 " +
                wallet.value.model +
                (wallet.value.fallback ? "（失败时会转交备用模型）" : "") +
                "，每千 tokens " +
                wallet.value.rate +
                " 积分，本次最多 " +
                wallet.value.limit +
                " 积分。余额 " +
                wallet.value.balance
              : "管理员尚未开启 AI 网关，收集的文件可以照常访问。"}
          </Alert>
        )}
        <Run
          disabled={!folder || !wallet.value?.ai}
          on={async () => {
            const x = await api<{ items: Sorted[]; cost: number; tokens: number }>("/drive/sort/preview", {
              Folder: folder,
              Instruction: rule,
              Excerpt: excerpt,
            });
            show(x.items);
            say("本次使用 " + x.tokens + " tokens，扣除 " + x.cost + " 积分");
            wallet.reload();
          }}
        >
          生成整理预览
        </Run>
        {message && <Alert severity="info">{message}</Alert>}
      </Card>
      {items.length > 0 && (
        <Card title="确认归档" sub="取消勾选以跳过文件。可直接修改目标文件夹名称。">
          {items.map((i) => (
            <Stack key={i.ID} {...row}>
              <Stack direction="row" alignItems="center" flex={1} minWidth={0}>
                <Checkbox
                  checked={!i.skip}
                  onChange={() => show(items.map((x) => (x === i ? { ...x, skip: !x.skip } : x)))}
                />
                <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                  {i.Name}
                </Typography>
              </Stack>
              <TextField
                label="目标子目录"
                size="small"
                value={i.Category}
                onChange={(e) => show(items.map((x) => (x === i ? { ...x, Category: e.target.value } : x)))}
              />
            </Stack>
          ))}
          <Run
            disabled={!selected.length}
            on={async () => {
              const failed = await api<string[]>("/drive/sort/apply", { Folder: folder, Items: selected });
              show(items.filter((x) => failed.includes(x.Name)));
              say(
                "已移动 " +
                  (selected.length - failed.length) +
                  " 份。" +
                  (failed.length ? "请检查剩余文件的位置与名称。" : ""),
              );
            }}
          >
            移动 {selected.length} 个文件
          </Run>
        </Card>
      )}
    </>
  );
}
export function Workspace() {
  return (
    <Shell title="收集与协作" tabs={["文件链接", "AI 智能整理", "存储位置"]}>
      {(tab) => (tab === 0 ? <Rooms /> : tab === 1 ? <Organizer /> : <Locations />)}
    </Shell>
  );
}
