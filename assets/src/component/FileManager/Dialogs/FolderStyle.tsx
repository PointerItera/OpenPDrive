import { useState } from "react";
import { Alert, Box, Button, IconButton, Stack, Tooltip, Typography, alpha } from "@mui/material";
import { CheckRounded, RemoveRounded } from "@mui/icons-material";
import { FileResponse, Metadata } from "../../../api/explorer";
import { patchFileMetadata } from "../../../redux/thunks/file";
import { useAppDispatch } from "../../../redux/hooks";
import { closeChangeIconDialog } from "../../../redux/globalStateSlice";
import FolderArt, { folderMarks } from "../Explorer/FolderArt";

const colors = [
  "#3986f6",
  "#00a5bf",
  "#16ae91",
  "#61a734",
  "#efa231",
  "#f4764c",
  "#ed6272",
  "#e764ae",
  "#9563eb",
  "#677995",
];
export default function FolderStyle({
  files,
  loading,
  setLoading,
}: {
  files: FileResponse[];
  loading: boolean;
  setLoading: (v: boolean) => void;
}) {
  const dispatch = useAppDispatch();
  const [tint, setTint] = useState(files[0]?.metadata?.[Metadata.icon_color] || "");
  const [mark, setMark] = useState(files[0]?.metadata?.[Metadata.folder_mark] || "");
  const [error, setError] = useState(false);
  const save = async (reset = false) => {
    if (loading) return;
    setError(false);
    setLoading(true);
    try {
      const color = reset ? "" : tint,
        emblem = reset ? "" : mark;
      await dispatch(
        patchFileMetadata(0, files, [
          { key: Metadata.icon_color, value: color, remove: !color },
          { key: Metadata.folder_mark, value: emblem, remove: !emblem },
          { key: Metadata.emoji, remove: true },
        ]),
      );
      dispatch(closeChangeIconDialog());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };
  return (
    <Stack gap={1.5}>
      <Stack alignItems="center" sx={{ p: 2, backgroundColor: "action.hover", borderRadius: "14px" }}>
        <FolderArt mark={mark} tint={tint} sx={{ fontSize: 84 }} />
        <Typography noWrap sx={{ maxWidth: "100%" }} fontWeight={500}>
          {files.length === 1 ? files[0].name : files.length + " 个文件夹将应用相同样式"}
        </Typography>
      </Stack>
      <Typography variant="body2" fontWeight={500}>
        颜色
      </Typography>
      <Stack direction="row" flexWrap="wrap" gap={1}>
        {colors.map((color, i) => (
          <IconButton
            key={color}
            size="small"
            aria-pressed={(tint || colors[0]) === color}
            aria-label={["蓝色", "湖蓝", "青绿", "草绿", "琥珀", "橙色", "珊瑚", "粉色", "紫色", "石板灰"][i]}
            onClick={() => setTint(color)}
            sx={{
              width: 32,
              height: 32,
              color: "#fff",
              bgcolor: color,
              "&:hover": { bgcolor: color, boxShadow: "0 0 0 3px " + alpha(color, 0.22) },
            }}
          >
            {(tint || colors[0]) === color && <CheckRounded sx={{ fontSize: 19 }} />}
          </IconButton>
        ))}
        <Box
          component="label"
          sx={{
            position: "relative",
            cursor: "pointer",
            borderRadius: "50%",
            width: 32,
            height: 32,
            background: "conic-gradient(#f28d74,#fad779,#6edca3,#64a3fa,#ca82f7,#f28d74)",
            "&:focus-within": { outline: "2px solid currentColor" },
          }}
        >
          <input
            aria-label="自定义颜色"
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(tint) ? tint : colors[0]}
            onChange={(e) => setTint(e.target.value)}
            style={{ opacity: 0, position: "absolute", inset: 0, width: "100%", height: "100%", cursor: "pointer" }}
          />
        </Box>
      </Stack>
      <Typography variant="body2" fontWeight={500}>
        图案
      </Typography>
      <Stack direction="row" flexWrap="wrap" gap={0.75}>
        {[["", [RemoveRounded, "无图案"]] as const, ...Object.entries(folderMarks)].map(([key, [Icon, label]]) => (
          <Tooltip title={label} key={key}>
            <IconButton
              aria-pressed={mark === key}
              aria-label={label}
              onClick={() => setMark(key)}
              sx={{
                borderRadius: "10px",
                color: mark === key ? "primary.main" : "text.secondary",
                bgcolor: mark === key ? "action.selected" : "action.hover",
                outline: mark === key ? "1px solid currentColor" : undefined,
              }}
            >
              <Icon fontSize="small" />
            </IconButton>
          </Tooltip>
        ))}
      </Stack>
      {error && <Alert severity="error">保存失败，请检查文件权限后重试。</Alert>}
      <Stack direction="row" alignItems="center" gap={1} sx={{ pt: 2, mt: 0.75, borderTop: 1, borderColor: "divider" }}>
        <Button disabled={loading} sx={{ mr: "auto", minWidth: 0 }} onClick={() => save(true)}>
          恢复默认
        </Button>
        <Button disabled={loading} sx={{ minWidth: 0 }} onClick={() => dispatch(closeChangeIconDialog())}>
          取消
        </Button>
        <Button variant="contained" disabled={loading} onClick={() => save()}>
          应用样式
        </Button>
      </Stack>
    </Stack>
  );
}
