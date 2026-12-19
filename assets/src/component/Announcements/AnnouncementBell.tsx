import {
  Badge,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  IconButton,
  Snackbar,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import { Close, NotificationsNone } from "@mui/icons-material";
import { useEffect, useRef, useState } from "react";
import { useAnnouncements } from "./Feed";
import { NoticeDetail, NoticeList } from "./NoticeList";
import { useLocation } from "react-router-dom";

export default function AnnouncementBell() {
  const { status, disconnected } = useAnnouncements();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<number>();
  const [alert, setAlert] = useState<number>();
  const last = useRef<number>();
  const location = useLocation();
  useEffect(() => {
    if (!status) return;
    if (
      last.current !== undefined &&
      status.latest > last.current &&
      location.pathname !== "/admin/announcements" &&
      !open
    ) {
      setAlert(status.latest);
    }
    if (!status.unread || status.latest < (last.current ?? 0)) setAlert(undefined);
    last.current = status.latest;
  }, [status, location.pathname, open]);
  return (
    <>
      <Tooltip title="公告">
        <IconButton
          aria-label={status?.unread ? "公告，" + status.unread + " 条未读" : "公告"}
          onClick={() => {
            setAlert(undefined);
            setOpen(true);
          }}
          sx={{ p: { xs: 1, sm: 1.5 } }}
        >
          <Badge color="error" badgeContent={status?.unread ?? 0} max={99}>
            <NotificationsNone />
          </Badge>
        </IconButton>
      </Tooltip>
      <Snackbar
        open={!!alert}
        key={alert}
        autoHideDuration={6500}
        onClose={() => setAlert(undefined)}
        message="收到一条新公告"
        action={
          <>
            <Button
              color="inherit"
              onClick={() => {
                setDetail(alert);
                setAlert(undefined);
              }}
            >
              查看
            </Button>
            <IconButton color="inherit" size="small" aria-label="关闭提醒" onClick={() => setAlert(undefined)}>
              <Close fontSize="small" />
            </IconButton>
          </>
        }
      />
      <Dialog open={open} fullWidth maxWidth="xs" onClose={() => setOpen(false)} aria-labelledby="notice-inbox">
        <DialogTitle id="notice-inbox">
          <Stack direction="row" alignItems="center" spacing={1}>
            <span>公告</span>
            <Typography component="span" variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
              {disconnected ? "正在重新连接…" : status?.unread ? status.unread + " 条未读" : ""}
            </Typography>
            <IconButton size="small" aria-label="关闭公告列表" onClick={() => setOpen(false)}>
              <Close fontSize="small" />
            </IconButton>
          </Stack>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          <NoticeList onSelect={setDetail} />
        </DialogContent>
      </Dialog>
      {detail && <NoticeDetail key={detail} id={detail} onClose={() => setDetail(undefined)} />}
    </>
  );
}
