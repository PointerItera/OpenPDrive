import { useState, useEffect } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { enqueueSnackbar } from "notistack";
import { send } from "../../api/request";
import { useAppDispatch } from "../../redux/hooks";
import { money } from "./Records";
type Plan = { id: number; title: string; gb: number; cents: number; instructions: string };
export function PlanPanel({
  personal,
  create,
  close,
  refresh,
}: {
  personal: boolean;
  create: boolean;
  close: () => void;
  refresh: () => void;
}) {
  const dispatch = useAppDispatch();
  const [plans, setPlans] = useState<Plan[]>();
  const [plan, setPlan] = useState<Plan>();
  const [title, setTitle] = useState("");
  const [gb, setGb] = useState("");
  const [price, setPrice] = useState("");
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    dispatch(send<Plan[]>("/plans"))
      .then((items) => {
        if (active) setPlans(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [dispatch, reload]);
  const valid =
    title.trim() &&
    instructions.trim() &&
    Number.isInteger(Number(gb)) &&
    Number(gb) > 0 &&
    Number(gb) <= 102400 &&
    /^\d{1,6}(\.\d{1,2})?$/.test(price) &&
    Number(price) > 0;
  const reset = () => {
    setPlan(undefined);
    close();
  };
  const submit = async () => {
    setBusy(true);
    try {
      if (create) {
        await dispatch(
          send("/admin/plans", {
            method: "POST",
            data: {
              title: title.trim(),
              instructions: instructions.trim(),
              gb: Number(gb),
              cents: Math.round(Number(price) * 100),
            },
          }),
        );
        setTitle("");
        setPrice("");
        setGb("");
        setInstructions("");
      } else if (plan) {
        await dispatch(
          send((personal ? "/orders/" : "/admin/plans/") + plan.id, { method: personal ? "POST" : "DELETE" }),
        );
      }
      enqueueSnackbar(create ? "套餐已上架" : personal ? "已下单，请按订单说明线下付款" : "套餐已下架", {
        variant: "success",
      });
      reset();
      setReload((x) => x + 1);
      refresh();
    } catch {
      /* Request errors are shown by Cloudreve. */
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box sx={{ mb: 3 }}>
      <Typography variant="h6" sx={{ mb: 1.5 }}>
        {personal ? "存储空间扩容" : "在售套餐"}
      </Typography>
      {plans?.length === 0 && (
        <Alert severity="info">
          {personal ? "暂无在售套餐，可在下方查看历史订单。" : "创建套餐并填写线下付款说明，用户即可在个人设置中下单。"}
        </Alert>
      )}
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,260px),1fr))" }}>
        {plans?.map((p) => (
          <Paper key={p.id} variant="outlined" sx={{ p: 2, borderRadius: 1.5 }}>
            <Typography fontWeight={600} sx={{ overflowWrap: "anywhere" }}>
              {p.title}
            </Typography>
            <Stack direction="row" sx={{ mt: 1, alignItems: "center", gap: 1 }}>
              <Typography variant="h6" color="primary">
                {p.gb} GB
              </Typography>
              <Typography variant="body2" sx={{ flexGrow: 1 }}>
                {money(p.cents)}
              </Typography>
              <Button size="small" onClick={() => setPlan(p)} variant={personal ? "outlined" : "text"}>
                {personal ? "立即扩容" : "下架"}
              </Button>
            </Stack>
          </Paper>
        ))}
      </Box>
      <Dialog open={create || !!plan} fullWidth maxWidth="xs" onClose={() => !busy && reset()}>
        <DialogTitle>{create ? "新建扩容套餐" : personal ? "确认订单" : "下架套餐？"}</DialogTitle>
        <DialogContent dividers>
          {create ? (
            <Stack spacing={2.5} sx={{ py: 1 }}>
              <TextField
                label="套餐名称"
                size="small"
                inputProps={{ maxLength: 80 }}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <Stack direction="row" spacing={1.5}>
                <TextField
                  label="扩容大小（GB）"
                  size="small"
                  type="number"
                  inputProps={{ min: 1, max: 102400 }}
                  value={gb}
                  onChange={(e) => setGb(e.target.value)}
                />
                <TextField
                  label="售价（元）"
                  size="small"
                  inputProps={{ inputMode: "decimal" }}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </Stack>
              <TextField
                multiline
                minRows={3}
                label="线下付款说明"
                helperText="向所有登录用户展示，确认收款后永久扩容。"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                inputProps={{ maxLength: 800 }}
              />
            </Stack>
          ) : (
            plan && (
              <Stack spacing={2}>
                <Typography fontWeight={600} sx={{ overflowWrap: "anywhere" }}>
                  {plan.title} · {plan.gb} GB · {money(plan.cents)}
                </Typography>
                <Typography variant="body2" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {personal ? plan.instructions : "下架后停止接受新订单，已有订单继续有效。"}
                </Typography>
                {personal && <Alert severity="info">下单后请线下付款，管理员确认收款后永久扩容。</Alert>}
              </Stack>
            )
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={reset} disabled={busy}>
            取消
          </Button>
          <Button
            disabled={busy || (create && !valid)}
            onClick={submit}
            variant="contained"
            color={create || personal ? "primary" : "error"}
          >
            {create ? "上架套餐" : personal ? "提交订单" : "确认下架"}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
