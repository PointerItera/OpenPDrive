import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Pagination,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import { NotificationsNone, Undo } from "@mui/icons-material";
import { useEffect, useState, lazy, Suspense } from "react";
import { defaultOpts, send } from "../../api/request";
import { useAppDispatch } from "../../redux/hooks";
import { useAnnouncements } from "./Feed";
const Markdown = lazy(() => import("./Markdown"));

export interface Notice {
  id: number;
  title: string;
  published_at: number;
  read: boolean;
}
interface Result {
  items: Notice[];
  page_size: number;
}
const date = (time: number) =>
  new Date(time).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const quiet = { ...defaultOpts, bypassSnackbar: () => true };
const loading = (
  <Box sx={{ p: 4, textAlign: "center" }}>
    <CircularProgress size={24} />
  </Box>
);

export function NoticeList({
  onSelect,
  onWithdraw,
}: {
  onSelect: (id: number) => void;
  onWithdraw?: (item: Notice) => void;
}) {
  const dispatch = useAppDispatch();
  const { status } = useAnnouncements();
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    dispatch(send<Result>("/announcements", { params: { page }, signal: controller.signal }, quiet))
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data?.items) throw new Error();
        if (!data.items.length && page > 1) setPage(page - 1);
        else setResult(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [dispatch, page, status?.version, retry]);
  if (error)
    return (
      <Alert severity="error" action={<Button onClick={() => setRetry((x) => x + 1)}>重试</Button>}>
        公告加载失败
      </Alert>
    );
  if (!result) return loading;
  if (!result.items.length)
    return (
      <Stack alignItems="center" spacing={1} sx={{ py: 5, color: "text.secondary" }}>
        <NotificationsNone fontSize="large" />
        <Typography variant="body2">暂无公告</Typography>
      </Stack>
    );
  const pages = Math.ceil((status?.total ?? 0) / result.page_size);
  return (
    <>
      <List disablePadding>
        {result.items.map((item, index) => (
          <ListItem
            key={item.id}
            disablePadding
            divider={index !== result.items.length - 1}
            secondaryAction={
              onWithdraw && (
                <Tooltip title="撤回公告">
                  <IconButton aria-label="撤回公告" onClick={() => onWithdraw(item)}>
                    <Undo fontSize="small" />
                  </IconButton>
                </Tooltip>
              )
            }
          >
            <ListItemButton onClick={() => onSelect(item.id)} sx={{ px: 2.5, py: 1.25 }}>
              {!onWithdraw && (
                <Box
                  sx={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    mr: 1.5,
                    flexShrink: 0,
                    bgcolor: item.read ? "transparent" : "primary.main",
                  }}
                />
              )}
              <ListItemText
                primary={item.title}
                secondary={date(item.published_at)}
                primaryTypographyProps={{
                  fontWeight: item.read || onWithdraw ? 500 : 700,
                  sx: { overflowWrap: "anywhere" },
                }}
                secondaryTypographyProps={{ variant: "caption", mt: 0.5 }}
              />
            </ListItemButton>
          </ListItem>
        ))}
      </List>
      {pages > 1 && (
        <Pagination
          sx={{ display: "flex", justifyContent: "center", my: 2 }}
          count={pages}
          page={page}
          size="small"
          siblingCount={0}
          onChange={(_, p) => {
            setResult(undefined);
            setPage(p);
          }}
        />
      )}
    </>
  );
}

export function NoticeDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const dispatch = useAppDispatch();
  const [notice, setNotice] = useState<Notice & { body: string }>();
  const [error, setError] = useState(false);
  const { status } = useAnnouncements();
  // Refresh an open detail if another administrator removes a post.
  useEffect(() => {
    const controller = new AbortController();
    const url = "/announcements/" + id;
    setError(false);
    dispatch(send<Notice & { body: string }>(url, { signal: controller.signal }, quiet))
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data?.body) throw new Error();
        setNotice(data);
        void dispatch(send(url + "/read", { method: "PUT" })).catch(() => {});
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [id, dispatch, status?.total]);
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose} aria-labelledby="announcement-title">
      <DialogTitle id="announcement-title" sx={{ overflowWrap: "anywhere" }}>
        {error ? "公告" : notice?.title ?? "公告"}
        {notice && !error && (
          <Typography component="div" variant="caption" color="text.secondary" sx={{ mt: 0.5 }}>
            {date(notice.published_at)}
          </Typography>
        )}
      </DialogTitle>
      <DialogContent dividers>
        {error ? (
          <Alert severity="info">公告已撤回或暂时无法加载。</Alert>
        ) : notice ? (
          <Suspense fallback={loading}>
            <Markdown body={notice.body} />
          </Suspense>
        ) : (
          loading
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>关闭</Button>
      </DialogActions>
    </Dialog>
  );
}
