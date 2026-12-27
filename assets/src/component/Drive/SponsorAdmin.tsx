import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  InputAdornment,
  Pagination,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useState } from "react";
import { uuidv4 } from "../../util";
import { Card, Run, Wait, row, success, useAPI, useLoad } from "./Shared";
import { rmb } from "./Sponsors";

type UserChoice = { uid: number; nick: string; email: string; paid: number; manual: number };
type Receipt = {
  id: number;
  uid: number;
  nick: string;
  cents: number;
  created: number;
  actor: number;
  revoked: number;
  revoked_by: number;
};
type Admin = { auto: boolean; items: Receipt[]; count: number };
const base = "/admin/drive/sponsors";

export function SponsorAdmin() {
  const [page, setPage] = useState(1);
  const state = useLoad<Admin>(base + "?page=" + page);
  const api = useAPI();
  const [options, setOptions] = useState<UserChoice[]>([]);
  const [term, setTerm] = useState("");
  const [searching, setSearching] = useState(false);
  const [user, setUser] = useState<UserChoice | null>(null);
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState(() => uuidv4());
  const [revoke, setRevoke] = useState<Receipt | null>(null);
  const [saving, setSaving] = useState(false);
  const cents = /^\d{1,7}(?:\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : 0;
  useEffect(() => {
    const query = term.trim();
    setOptions([]);
    if (!query || user) {
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      api<UserChoice[]>(base + "/users", { query })
        .then((results) => {
          if (active) setOptions(results);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [api, term, user]);
  const data = state.value;
  if (!data) return <Wait state={state} />;
  const updateAuto = async (auto: boolean) => {
    setSaving(true);
    try {
      await api(base, { auto }, "PUT");
      state.reload();
      success(auto ? "已将站内实付计入赞助榜" : "已切换为仅手动录入");
    } catch {
      /* shared error notification */
    } finally {
      setSaving(false);
    }
  };
  const add = async () => {
    if (!user || !cents) return;
    setSaving(true);
    try {
      await api(base, { uid: user.uid, cents, ref });
      success("已为 " + user.nick + " 录入 " + rmb(cents));
      setUser(null);
      setAmount("");
      setTerm("");
      setRef(uuidv4());
      if (page === 1) state.reload();
      else setPage(1);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <Card title="榜单设置" sub="关闭自动统计后，榜单只展示手动录入的赞助。重新开启后会恢复历史实付金额。">
        <FormControlLabel
          control={<Switch checked={data.auto} disabled={saving} onChange={(_, v) => void updateAuto(v)} />}
          label="自动统计站内人民币实付"
        />
      </Card>
      <Card title="手动录入赞助" sub="用于站外转账等尚未计入的赞助。补录只影响榜单，已确认的站内付款无需再录。">
        <Stack {...row}>
          <Autocomplete<UserChoice>
            sx={{ flex: 1, minWidth: 0 }}
            value={user}
            disabled={saving}
            options={options}
            loading={searching}
            filterOptions={(items) => items}
            getOptionLabel={(u) => u.nick + " · " + u.email + " (#" + u.uid + ")"}
            isOptionEqualToValue={(u, v) => u.uid === v.uid}
            onChange={(_, v) => {
              setUser(v);
              setTerm("");
              setRef(uuidv4());
            }}
            onInputChange={(_, v, reason) => {
              if (reason === "input") {
                setUser(null);
                setTerm(v);
              } else if (reason === "clear") {
                setUser(null);
                setTerm("");
              }
            }}
            noOptionsText={term.trim() ? "没有匹配的用户" : "输入昵称、邮箱或用户 ID"}
            loadingText="正在搜索…"
            renderInput={(params) => <TextField {...params} label="选择用户" placeholder="昵称、邮箱或用户 ID" />}
          />
          <TextField
            label="赞助金额（元）"
            value={amount}
            disabled={saving}
            sx={{ width: { xs: "100%", sm: 205 } }}
            placeholder="0.00"
            inputProps={{ inputMode: "decimal", maxLength: 10 }}
            InputProps={{ startAdornment: <InputAdornment position="start">¥</InputAdornment> }}
            error={!!amount && !cents}
            helperText={amount && !cents ? "请输入正数，最多两位小数" : undefined}
            onChange={(e) => {
              setAmount(e.target.value.trim());
              setRef(uuidv4());
            }}
          />
        </Stack>
        {user && (
          <Alert severity={data.auto && user.paid > 0 ? "warning" : "info"}>
            {user.nick} · 站内实付 {rmb(user.paid)} · 已补录 {rmb(user.manual)}
            {cents > 0 ? " · 本次录入后上榜金额 " + rmb((data.auto ? user.paid : 0) + user.manual + cents) : ""}
          </Alert>
        )}
        <Run disabled={!user || !cents || saving} on={add}>
          确认录入{cents > 0 ? " " + rmb(cents) : ""}
        </Run>
      </Card>
      <Card title="补录记录" sub="撤销后榜单会减去对应金额，记录保留供核对。">
        {data.items.length === 0 && <Typography color="text.secondary">暂无手动录入的赞助</Typography>}
        {data.items.map((v) => (
          <Stack
            key={v.id}
            direction="row"
            alignItems="center"
            spacing={1.5}
            sx={{ borderTop: 1, borderColor: "divider", pt: 1.5 }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography noWrap>
                {v.nick || "已注销用户"} · #{v.uid}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {new Date(v.created).toLocaleString()} · 管理员 #{v.actor}
              </Typography>
            </Box>
            <Typography fontWeight={600} sx={{ textDecoration: v.revoked ? "line-through" : undefined }}>
              {rmb(v.cents)}
            </Typography>
            {v.revoked ? (
              <Typography variant="caption" color="text.secondary">
                已撤销
              </Typography>
            ) : (
              <Button disabled={saving} color="error" onClick={() => setRevoke(v)}>
                撤销
              </Button>
            )}
          </Stack>
        ))}
        {data.count > 20 && (
          <Pagination size="small" page={page} onChange={(_, n) => setPage(n)} count={Math.ceil(data.count / 20)} />
        )}
      </Card>
      <Dialog
        open={!!revoke}
        onClose={() => {
          if (!saving) setRevoke(null);
        }}
      >
        <DialogTitle>撤销这笔赞助？</DialogTitle>
        <DialogContent>
          {revoke &&
            "将从 " +
              (revoke.nick || "用户") +
              "（#" +
              revoke.uid +
              "）的累计赞助中扣除 " +
              rmb(revoke.cents) +
              "。此操作不会发起退款。"}
        </DialogContent>
        <DialogActions>
          <Button disabled={saving} onClick={() => setRevoke(null)}>
            取消
          </Button>
          <Run
            on={async () => {
              if (!revoke) return;
              setSaving(true);
              try {
                await api(base + "/" + revoke.id, undefined, "DELETE");
                setRevoke(null);
                setUser(null);
                setTerm("");
                state.reload();
                success("已撤销补录");
              } finally {
                setSaving(false);
              }
            }}
          >
            确认撤销
          </Run>
        </DialogActions>
      </Dialog>
    </>
  );
}
