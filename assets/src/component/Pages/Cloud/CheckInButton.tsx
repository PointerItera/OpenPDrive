import { CheckRounded, EventAvailableOutlined, RefreshRounded } from "@mui/icons-material";
import { Button, Tooltip } from "@mui/material";
import { enqueueSnackbar } from "notistack";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CheckInStatus } from "../../../api/checkin";
import { defaultOpts, send } from "../../../api/request";
import { useAppDispatch } from "../../../redux/hooks";

const endpoint = "/drive/checkin";

export function CheckInButton() {
  const dispatch = useAppDispatch();
  const [status, setStatus] = useState<CheckInStatus>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const load = useCallback(
    async (claim: boolean) => {
      if (pending.current) return;
      pending.current = true;
      if (claim) setBusy(true);
      try {
        const result = await dispatch(
          send<CheckInStatus>(
            endpoint,
            { method: claim ? "POST" : "GET", timeout: 15000 },
            {
              ...defaultOpts,
              bypassSnackbar: () => !claim,
            },
          ),
        );
        setStatus(result);
        setFailed(false);
        if (claim && result.awarded) {
          enqueueSnackbar("签到成功，获得 " + result.points + " 积分", { variant: "success" });
        } else if (claim && !result.rules.enabled) {
          enqueueSnackbar("每日签到已暂停", { variant: "info" });
        }
      } catch {
        // If a POST timed out, read today's ledger before offering another claim.
        setFailed(true);
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
    [dispatch],
  );

  useEffect(() => {
    void load(false);
    const refresh = () => {
      if (!document.hidden) void load(false);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [load]);

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => void load(false), status.reset_in_ms + 250);
    return () => window.clearTimeout(timer);
  }, [status, load]);

  if (status && !status.rules.enabled) return null;
  if (!status && !failed) return null;
  const done = !!status?.points && !failed;
  const min = status?.rules.min_points;
  const max = status?.rules.max_points;
  const range = min === max ? min : min + "～" + max;
  const label = failed ? "重试签到状态" : done ? "已签到 +" + status?.points : busy ? "签到中…" : "签到领积分";
  const Icon = failed ? RefreshRounded : done ? CheckRounded : EventAvailableOutlined;
  return (
    <Tooltip
      title={
        failed
          ? "暂时无法获取签到状态"
          : done
            ? "积分已到账，北京时间明天零点可再次签到"
            : "每日可领 " + range + " 积分"
      }
    >
      <span aria-live="polite">
        <Button
          disabled={busy || done}
          size="small"
          startIcon={<Icon />}
          onClick={() => void load(!failed)}
          sx={(t) => ({
            borderRadius: 20,
            px: 1.5,
            minHeight: 32,
            whiteSpace: "nowrap",
            fontSize: 13,
            fontWeight: 600,
            color: t.palette.mode === "dark" ? "#bfdeff" : "#115dbf",
            bgcolor: t.palette.mode === "dark" ? "#203e6b" : "#ffffffd9",
            border: "1px solid",
            borderColor: t.palette.mode === "dark" ? "#ffffff26" : "#ffffff",
            "& .MuiButton-startIcon": { mr: 0.65 },
            "&:hover": { bgcolor: t.palette.mode === "dark" ? "#325589" : "#fff", boxShadow: "0 3px 12px #10539b1f" },
            "&.Mui-disabled": { color: "inherit", opacity: 0.8 },
          })}
        >
          {label}
        </Button>
      </span>
    </Tooltip>
  );
}
