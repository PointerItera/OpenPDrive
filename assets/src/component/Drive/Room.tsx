import { Box, Stack, Button, Typography, Container, Alert, LinearProgress } from "@mui/material";
import { CloudUploadOutlined, FolderOutlined } from "@mui/icons-material";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CloudPage } from "../Pages/Cloud/CloudShared";
import SessionManager from "../../session";
import { useLoad, Run, useAPI, Card, success, Wait } from "./Shared";
import { sizeToString } from "../../util";
import { enqueueSnackbar } from "notistack";
type Item = { Name: string; ID: number; Folder: boolean; Size: number };
type LinkInfo = {
  title: string;
  expires: number;
  upload: boolean;
  edit: boolean;
  delete: boolean;
  read: boolean;
  locked: boolean;
  single: boolean;
  direct: boolean;
  assign: boolean;
  assignees: Record<number, string>;
  price: number;
  left: number;
  files?: Item[];
};
export function RoomPage() {
  const { code } = useParams(),
    api = useAPI(),
    member = !!SessionManager.currentLoginOrNull();
  const [dir, set] = useState<string[]>([]),
    [busy, wait] = useState(false),
    [sent, show] = useState("");
  const path = (op: string, name = "", to = "") =>
    "/drive/link/" +
    encodeURIComponent(code ?? "") +
    "/" +
    op +
    "?" +
    new URLSearchParams({ dir: dir.join("/"), name, to });
  const state = useLoad<LinkInfo>(path("info")),
    v = state.value;
  const upload = async (list: File[], name?: string) => {
    wait(true);
    show("");
    let n = 0;
    try {
      for (const file of list) {
        if (!file.size || file.size > 32 * 1024 * 1024) {
          enqueueSnackbar("请提交 1 字节至 32 MB 的文件", { variant: "error" });
          continue;
        }
        await api(path(name ? "replace" : "upload", name ?? file.name), file);
        n++;
      }
    } catch {
    } finally {
      wait(false);
      if (n) {
        show("已成功提交 " + n + " 个文件");
        state.reload();
      }
    }
  };
  async function download(name: string) {
    const headers = new Headers();
    if (member) headers.set("Authorization", "Bearer " + (await SessionManager.getAccessToken()));
    const response = await fetch("/api/v4" + path("download", name), { headers });
    if (!response.ok || !response.headers.has("Content-Disposition")) {
      enqueueSnackbar(response.status === 402 ? "发布者直链流量不足，请联系发布者" : "文件暂时无法下载，请刷新页面", {
        variant: "error",
      });
      return;
    }
    const a = document.createElement("a");
    a.download = name;
    a.href = URL.createObjectURL(await response.blob());
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return (
    <CloudPage title={v?.title ?? "文件链接"}>
      <Box sx={{ overflow: "auto", py: { xs: 3, sm: 6 } }}>
        <Container maxWidth="md">
          {!v ? (
            state.failed ? (
              <Alert severity="warning">
                链接尚未通过审核、已失效或仅对受邀账号开放。
                {!member && (
                  <Button component={Link} to={"/session?redirect=" + encodeURIComponent(location.pathname)}>
                    登录后查看
                  </Button>
                )}
              </Alert>
            ) : (
              <Wait state={state} />
            )
          ) : (
            <Card
              title={v.title}
              sub={
                new Date(v.expires).toLocaleString() + " 截止" + (v.upload ? " · 还可提交 " + v.left + " 个文件" : "")
              }
            >
              {sent && <Alert severity="success">{sent}</Alert>}
              {v.locked &&
                (member ? (
                  <Run
                    on={async () => {
                      if (confirm("确认支付 " + v.price + " 积分给分享者？")) {
                        await api(path("buy"), {});
                        state.reload();
                      }
                    }}
                  >
                    使用 {v.price} 积分解锁
                  </Run>
                ) : (
                  <Button component={Link} to={"/session?redirect=" + encodeURIComponent(location.pathname)}>
                    登录并解锁 · {v.price} 积分
                  </Button>
                ))}
              {v.upload && (
                <Box
                  sx={{
                    p: 4,
                    border: "1px dashed",
                    borderColor: "divider",
                    borderRadius: 2,
                    textAlign: "center",
                    bgcolor: "action.hover",
                  }}
                >
                  <CloudUploadOutlined color="primary" sx={{ fontSize: 40 }} />
                  <Typography variant="body2" my={1.5}>
                    {!v.read && "无需登录，只有收集者能查看提交的文件。"}每个文件最多 32 MB
                  </Typography>
                  <Button variant="contained" component="label" disabled={busy || v.left === 0}>
                    选择并提交文件
                    <input
                      hidden
                      multiple
                      type="file"
                      onChange={(e) => {
                        void upload(Array.from(e.target.files ?? []));
                        e.target.value = "";
                      }}
                    />
                  </Button>
                </Box>
              )}
              {busy && <LinearProgress />}
              {dir.length > 0 && <Button onClick={() => set(dir.slice(0, -1))}>返回上级 · /{dir.join("/")}</Button>}
              {v.files?.length === 0 && <Typography color="text.secondary">这里还没有文件</Typography>}
              {v.files?.map((i) => (
                <Stack
                  key={i.ID}
                  direction="row"
                  alignItems="center"
                  flexWrap="wrap"
                  gap={1}
                  sx={{ pt: 1, borderTop: 1, borderColor: "divider" }}
                >
                  {i.Folder ? (
                    <Button startIcon={<FolderOutlined />} onClick={() => set([...dir, i.Name])}>
                      {i.Name}
                    </Button>
                  ) : (
                    <>
                      <Box minWidth={140} flex={1}>
                        <Typography sx={{ overflowWrap: "anywhere" }}>{i.Name}</Typography>
                        {v.assignees?.[i.ID] && <Typography variant="body2">负责人 · {v.assignees[i.ID]}</Typography>}
                        <Typography variant="caption" color="text.secondary">
                          {sizeToString(i.Size)}
                        </Typography>
                      </Box>
                      <Button onClick={() => download(i.Name)}>下载</Button>
                      {v.direct && (
                        <Button
                          onClick={async () => {
                            await navigator.clipboard.writeText(location.origin + "/api/v4" + path("download", i.Name));
                            success("已复制文件直链");
                          }}
                        >
                          复制直链
                        </Button>
                      )}
                      {v.assign && (
                        <Button
                          onClick={async () => {
                            const Email = prompt("输入负责人的注册邮箱，留空取消指派");
                            if (Email !== null) {
                              await api(path("assign", i.Name), { Email });
                              state.reload();
                            }
                          }}
                        >
                          负责人
                        </Button>
                      )}
                      {v.edit && (
                        <Button disabled={busy} component="label">
                          替换
                          <input
                            hidden
                            type="file"
                            onChange={(e) => {
                              if (e.target.files?.length && confirm("确认替换 " + i.Name + "？"))
                                void upload(Array.from(e.target.files), i.Name);
                              e.target.value = "";
                            }}
                          />
                        </Button>
                      )}
                      {v.edit && !v.single && (
                        <Button
                          onClick={async () => {
                            const name = prompt("新文件名", i.Name);
                            if (name && name !== i.Name) {
                              await api(path("rename", i.Name, name), {});
                              state.reload();
                            }
                          }}
                        >
                          改名
                        </Button>
                      )}
                      {v.delete && (
                        <Button
                          color="error"
                          onClick={async () => {
                            if (confirm("将 " + i.Name + " 移入回收站？")) {
                              await api(path("delete", i.Name), {});
                              state.reload();
                            }
                          }}
                        >
                          删除
                        </Button>
                      )}
                    </>
                  )}
                </Stack>
              ))}
            </Card>
          )}
        </Container>
      </Box>
    </CloudPage>
  );
}
