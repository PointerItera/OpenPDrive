import { OutlinedFlag } from "@mui/icons-material";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from "@mui/material";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { enqueueSnackbar } from "notistack";
import { send } from "../../api/request";
import { Share } from "../../api/explorer";
import SessionManager from "../../session";
import { useAppDispatch } from "../../redux/hooks";

export default function ReportButton({ share }: { share: Share }) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("版权侵权");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const user = SessionManager.currentLoginOrNull()?.user;
  if (user && user.id === share.owner.id) return null;
  const submit = async () => {
    setBusy(true);
    try {
      await dispatch(
        send("/share/report/" + encodeURIComponent(share.id), {
          method: "POST",
          data: { reason, details: details.trim() },
        }),
      );
      enqueueSnackbar("举报已提交，可在设置的「我的举报」中查看进度", { variant: "success" });
      setDetails("");
      setOpen(false);
    } catch {
      /* Retain the input on failure. */
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        size="small"
        color="inherit"
        sx={{ color: "text.secondary", flexShrink: 0 }}
        startIcon={<OutlinedFlag />}
        onClick={(e) => {
          e.stopPropagation();
          if (!user) {
            navigate("/session?redirect=" + encodeURIComponent(location.pathname + location.search));
            return;
          }
          setOpen(true);
        }}
      >
        举报
      </Button>
      <Dialog
        open={open}
        onClose={() => !busy && setOpen(false)}
        fullWidth
        maxWidth="xs"
        onClick={(e) => e.stopPropagation()}
      >
        <DialogTitle>举报分享</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <TextField select size="small" label="举报原因" value={reason} onChange={(e) => setReason(e.target.value)}>
              {["版权侵权", "诈骗或钓鱼", "恶意软件", "违法内容", "隐私泄露", "其他"].map((v) => (
                <MenuItem key={v} value={v}>
                  {v}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="举报说明"
              multiline
              minRows={4}
              inputProps={{ maxLength: 1500 }}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="请说明涉及的文件和具体问题"
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)} disabled={busy}>
            取消
          </Button>
          <Button onClick={submit} variant="contained" disabled={busy || !details.trim()}>
            提交举报
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
