import { CampaignOutlined, SendOutlined } from "@mui/icons-material";
import {
  Alert,
  Box,
  Button,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { enqueueSnackbar } from "notistack";
import { useState } from "react";
import { send } from "../../api/request";
import { useAppDispatch } from "../../redux/hooks";
import { useAnnouncements } from "../Announcements/Feed";
import Markdown from "../Announcements/Markdown";
import { Notice, NoticeDetail, NoticeList } from "../Announcements/NoticeList";
import PageContainer from "../Pages/PageContainer";
import PageHeader from "../Pages/PageHeader";

export default function Announcements() {
  const dispatch = useAppDispatch();
  const { status, disconnected } = useAnnouncements();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState(false);
  const [withdraw, setWithdraw] = useState<Notice>();
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<number>();
  const [revision, setRevision] = useState(0);
  const publish = async () => {
    if (busy || !title.trim() || !body.trim()) return;
    setBusy(true);
    try {
      await dispatch(
        send("/admin/announcements", { method: "POST", data: { title: title.trim(), body: body.trim() } }),
      );
      setTitle("");
      setBody("");
      setPreview(false);
      setRevision((value) => value + 1);
      enqueueSnackbar("公告已发布", { variant: "success" });
    } catch {
      // The request handler reports errors. Keep the draft for retry.
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!withdraw || busy) return;
    setBusy(true);
    try {
      await dispatch(send("/admin/announcements/" + withdraw.id, { method: "DELETE" }));
      setWithdraw(undefined);
      setRevision((value) => value + 1);
      enqueueSnackbar("公告已撤回", { variant: "success" });
    } catch {
      // Leave the confirmation open on failure.
    } finally {
      setBusy(false);
    }
  };
  return (
    <PageContainer>
      <Container maxWidth="md">
        <PageHeader title="公告管理" />
        <Stack spacing={3}>
          {disconnected && <Alert severity="warning">正在重新连接公告服务…</Alert>}
          <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 2 }}>
            <Stack spacing={2} sx={{ p: { xs: 2, sm: 3 } }}>
              <Stack direction="row" alignItems="center" spacing={1}>
                <CampaignOutlined color="primary" />
                <Typography variant="h6">新公告</Typography>
              </Stack>
              <TextField
                fullWidth
                label="公告标题"
                value={title}
                disabled={busy}
                onChange={(e) => setTitle(e.target.value)}
                inputProps={{ maxLength: 120 }}
                size="small"
              />
              <Box sx={{ border: 1, borderColor: "divider", borderRadius: 1, overflow: "hidden" }}>
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  sx={{ pr: 2, borderBottom: 1, borderColor: "divider" }}
                >
                  <Tabs
                    value={preview ? 1 : 0}
                    onChange={(_, value) => setPreview(value === 1)}
                    sx={{ minHeight: 40, "& .MuiTab-root": { minHeight: 40, minWidth: 70, py: 1 } }}
                  >
                    <Tab label="编辑" />
                    <Tab label="预览" />
                  </Tabs>
                  <Typography variant="caption" color="text.secondary">
                    Markdown
                  </Typography>
                </Stack>
                {preview ? (
                  <Box sx={{ minHeight: 196, p: 2 }}>
                    {title.trim() && (
                      <Typography variant="h6" sx={{ mb: 2, overflowWrap: "anywhere" }}>
                        {title.trim()}
                      </Typography>
                    )}
                    {body.trim() ? (
                      <Markdown body={body.trim()} />
                    ) : (
                      <Typography color="text.secondary" variant="body2">
                        输入正文后可在这里查看排版。
                      </Typography>
                    )}
                  </Box>
                ) : (
                  <TextField
                    variant="standard"
                    fullWidth
                    multiline
                    minRows={7}
                    maxRows={16}
                    value={body}
                    disabled={busy}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder={"输入公告正文，支持 Markdown 格式…\n\n## 更新内容\n- **新功能**\n- 使用说明"}
                    InputProps={{ disableUnderline: true }}
                    inputProps={{ maxLength: 20000, "aria-label": "公告正文" }}
                    sx={{ p: 2, "& textarea": { lineHeight: 1.7 } }}
                  />
                )}
              </Box>
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                <Typography variant="body2" color="text.secondary">
                  发布后将通知所有用户
                </Typography>
                <Button
                  variant="contained"
                  disableElevation
                  startIcon={<SendOutlined />}
                  sx={{ flexShrink: 0 }}
                  onClick={publish}
                  disabled={busy || !title.trim() || !body.trim()}
                >
                  发布公告
                </Button>
              </Stack>
            </Stack>
          </Paper>
          <Box>
            <Typography variant="h6" sx={{ mb: 1.5 }}>
              已发布{status?.total ? " · " + status.total : ""}
            </Typography>
            <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 2 }}>
              <NoticeList key={revision} onSelect={setSelected} onWithdraw={setWithdraw} />
            </Paper>
          </Box>
        </Stack>
      </Container>
      {selected && <NoticeDetail key={selected} id={selected} onClose={() => setSelected(undefined)} />}
      <Dialog open={!!withdraw} onClose={() => !busy && setWithdraw(undefined)} maxWidth="xs" fullWidth>
        <DialogTitle>撤回公告？</DialogTitle>
        <DialogContent sx={{ overflowWrap: "anywhere" }}>
          撤回后，所有用户都将无法再查看《{withdraw?.title}》。
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setWithdraw(undefined)} disabled={busy}>
            取消
          </Button>
          <Button color="error" onClick={remove} disabled={busy}>
            确认撤回
          </Button>
        </DialogActions>
      </Dialog>
    </PageContainer>
  );
}
