import { ContentCopyRounded, PeopleAltOutlined, RefreshRounded } from "@mui/icons-material";
import {
  Alert,
  Box,
  Button,
  FormControlLabel,
  LinearProgress,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Card, row, Run, success, useAPI, useLoad, Wait } from "./Shared";

type Rules = { enabled: boolean; inviter_points: number; welcome_points: number; monthly_limit: number };
type Report = { rules: Rules; ready: boolean; paid: number; pending: number; points: number };
type Stats = { rules: Rules; code?: string; this_month: number; pending: number; rewarded: number; earned: number };

function Counters({ items }: { items: [string, number][] }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 1 }}>
      {items.map(([label, value]) => (
        <Box key={label}>
          <Typography variant="body2" color="text.secondary">
            {label}
          </Typography>
          <Typography variant="h5" fontWeight={600} sx={{ overflowWrap: "anywhere" }}>
            {value.toLocaleString()}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

export function ReferralPanel() {
  const data = useLoad<Stats>("/drive/referrals");
  const stats = data.value;
  const [manual, setManual] = useState(false);
  if (!stats) return <Wait state={data} />;
  const { code, rules: r } = stats;
  const url = location.origin + "/session/signup?invite=" + encodeURIComponent(code ?? "");
  const full = stats.this_month >= r.monthly_limit;
  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      success(label + "已复制");
      setManual(false);
    } catch {
      setManual(true);
    }
  };
  return (
    <>
      {code && r.enabled ? (
        <Card
          title="邀请好友，赚积分"
          sub={
            "好友首次注册并激活邮箱后，你得 " +
            r.inviter_points +
            " 积分" +
            (r.welcome_points ? "，好友得 " + r.welcome_points + " 积分" : "") +
            "。"
          }
        >
          <Stack direction="row" alignItems="center" gap={1.5}>
            <PeopleAltOutlined color="primary" />
            <Typography flex={1} variant="body2">
              本月已奖励 {stats.this_month} / {r.monthly_limit} 人
            </Typography>
          </Stack>
          <LinearProgress
            variant="determinate"
            value={Math.min(100, (stats.this_month / r.monthly_limit) * 100)}
            sx={{ height: 7, borderRadius: 4 }}
          />
          {full ? (
            <Alert severity="info">本月奖励名额已用完，次月 1 日恢复。本月继续激活的好友和你都不会获得积分。</Alert>
          ) : (
            <>
              <TextField
                fullWidth
                label="专属邀请链接"
                value={url}
                InputProps={{ readOnly: true }}
                onFocus={(e) => e.target.select()}
              />
              <Stack {...row} alignItems={{ sm: "center" }}>
                <Button startIcon={<ContentCopyRounded />} variant="contained" onClick={() => copy(url, "邀请链接")}>
                  复制链接
                </Button>
                <Typography variant="body2" sx={{ letterSpacing: 1 }}>
                  {code}
                </Typography>
                <Button onClick={() => copy(code, "邀请码")}>复制邀请码</Button>
              </Stack>
              {manual && <Alert severity="info">浏览器未允许自动复制，请手动选中链接或邀请码。</Alert>}
            </>
          )}
          <Typography color="text.secondary" variant="body2">
            通过链接注册会自动填入邀请码。每人仅限首次注册，按邮箱激活顺序占用名额。每月 1 日零点（北京时间）重置。
          </Typography>
        </Card>
      ) : (
        <Alert severity="info">邀请奖励暂未开放。</Alert>
      )}
      <Card title="我的邀请">
        <Counters
          items={[
            ["待激活", stats.pending],
            ["累计获奖人数", stats.rewarded],
            ["累计获得积分", stats.earned],
          ]}
        />
        <Button sx={{ alignSelf: "flex-start" }} startIcon={<RefreshRounded />} onClick={data.reload}>
          刷新记录
        </Button>
      </Card>
    </>
  );
}

const adminPath = "/admin/drive/referrals";
export function ReferralAdmin() {
  const data = useLoad<Report>(adminPath);
  return data.value ? <RuleForm report={data.value} reload={data.reload} /> : <Wait state={data} />;
}

function RuleForm({ report, reload }: { report: Report; reload: () => void }) {
  const api = useAPI();
  const [r, set] = useState(report.rules);
  const fields = [
    ["inviter_points", "邀请人积分", 1, 100000],
    ["welcome_points", "新人积分", 0, 100000],
    ["monthly_limit", "每人每月奖励名额", 1, 1000],
  ] as const;
  const valid = fields.every(([k, , min, max]) => Number.isInteger(r[k]) && r[k] >= min && r[k] <= max);
  return (
    <>
      <Card title="邀请奖励" sub="用户可在「我的积分」中复制邀请链接或邀请码。">
        <FormControlLabel
          control={<Switch checked={r.enabled} onChange={(_, enabled) => set({ ...r, enabled })} />}
          label="开放邀请奖励"
        />
        {!report.ready && <Alert severity="warning">开启活动前，请在参数设置中开放注册并启用邮箱激活。</Alert>}
        <Stack {...row}>
          {fields.map(([k, label, min, max]) => (
            <TextField
              key={k}
              fullWidth
              label={label}
              type="number"
              value={Number.isNaN(r[k]) ? "" : r[k]}
              inputProps={{ min, max, step: 1 }}
              error={!Number.isInteger(r[k]) || r[k] < min || r[k] > max}
              onChange={(e) => set({ ...r, [k]: e.target.value === "" ? NaN : Number(e.target.value) })}
              helperText={k === "welcome_points" ? "填 0 只奖励邀请人" : min + " 至 " + max}
            />
          ))}
        </Stack>
        {valid && (
          <Typography variant="body2">
            按当前设置，每位邀请人每月最多可获得 {(r.inviter_points * r.monthly_limit).toLocaleString()}{" "}
            积分，含新人奖励共计 {((r.inviter_points + r.welcome_points) * r.monthly_limit).toLocaleString()} 积分。
          </Typography>
        )}
        <Alert severity="info">
          积分数按首次注册时的设置确定，名额按激活时的上限计算。按北京时间自然月重置。活动暂停或名额用完期间激活，双方均不获奖，后续不补发。
        </Alert>
        <Run
          disabled={!valid || (r.enabled && !report.ready)}
          on={async () => {
            await api(adminPath, r, "PUT");
            success("邀请奖励设置已保存");
            reload();
          }}
        >
          保存设置
        </Run>
      </Card>
      <Card title="活动统计">
        <Counters
          items={[
            ["待激活", report.pending],
            ["已奖励邀请", report.paid],
            ["累计发放积分", report.points],
          ]}
        />
        <Button startIcon={<RefreshRounded />} sx={{ alignSelf: "flex-start" }} onClick={reload}>
          刷新统计
        </Button>
      </Card>
    </>
  );
}
