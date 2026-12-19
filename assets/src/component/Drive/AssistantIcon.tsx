import {
  Avatar,
  Box,
  Button,
  Stack,
  Typography,
  FormControlLabel,
  Switch,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import { CloudRounded, SmartToyRounded, AutoAwesomeRounded, FileUploadOutlined } from "@mui/icons-material";
import { useEffect, useState } from "react";
import { enqueueSnackbar } from "notistack";
import SessionManager from "../../session";

export type AssistantStyle = { Enabled: boolean; Icon: string; Greeting: string };
const choices = [
  {
    id: "spark",
    label: "星光",
    glyph: AutoAwesomeRounded,
    background: "linear-gradient(145deg,#51cffa,#2368ec 62%,#6640d5)",
  },
  { id: "cloud", label: "云朵", glyph: CloudRounded, background: "linear-gradient(145deg,#54dec9,#008ab6)" },
  { id: "bot", label: "小助手", glyph: SmartToyRounded, background: "linear-gradient(145deg,#b090fa,#6152d5)" },
];

export function AssistantIcon({ icon, size = 48 }: { icon: string; size?: number }) {
  const choice = choices.find((x) => x.id === icon) ?? choices[0];
  const Glyph = choice.glyph;
  const src = icon.startsWith("data:image/png;base64,") ? icon : undefined;
  return (
    <Avatar
      src={src}
      alt=""
      imgProps={{ draggable: false }}
      sx={{
        width: size,
        height: size,
        background: src ? "transparent" : choice.background,
        color: "white",
        pointerEvents: "none",
      }}
    >
      <Glyph sx={{ fontSize: size * 0.55 }} />
    </Avatar>
  );
}

async function thumbnail(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error();
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const side = Math.min(bitmap.width, bitmap.height);
    for (const px of [128, 96, 72]) {
      canvas.width = canvas.height = px;
      const c = canvas.getContext("2d")!;
      c.imageSmoothingQuality = "high";
      c.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, px, px);
      const url = canvas.toDataURL("image/png");
      if (url.length <= 32768) return url;
    }
    throw new Error();
  } finally {
    bitmap.close();
  }
}

export function IconPicker({ icon, onChange }: { icon: string; onChange: (icon: string) => void }) {
  const [loading, setLoading] = useState(false);
  return (
    <Stack spacing={1}>
      <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
        <ToggleButtonGroup
          exclusive
          size="small"
          aria-label="悬浮窗图标"
          value={icon || "spark"}
          onChange={(_, v) => {
            if (v) onChange(v);
          }}
        >
          {choices.map((x) => (
            <ToggleButton key={x.id} value={x.id} aria-label={x.label} title={x.label}>
              <AssistantIcon icon={x.id} size={30} />
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Button component="label" disabled={loading} startIcon={<FileUploadOutlined />}>
          {loading ? "处理中…" : "上传图片"}
          <input
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setLoading(true);
              try {
                onChange(await thumbnail(file));
              } catch {
                enqueueSnackbar("请选择 5 MB 以内的 PNG、JPG 或 WebP 图片", { variant: "error" });
              } finally {
                setLoading(false);
              }
            }}
          />
        </Button>
      </Stack>
      <Typography color="text.secondary" variant="caption">
        PNG、JPG 或 WebP，最大 5 MB。图片会居中裁剪为圆形头像。
      </Typography>
    </Stack>
  );
}
const changed = "opd-assistant-preference";
type Pref = { hidden?: boolean; icon?: string; x?: number; y?: number };
export function useAssistantPref() {
  const key = "opd.assistant." + SessionManager.currentLoginOrNull()?.user.id;
  const read = (): Pref => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
    } catch {
      return {};
    }
  };
  const [pref, set] = useState(read);
  useEffect(() => {
    const update = () => set(read());
    window.addEventListener(changed, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(changed, update);
      window.removeEventListener("storage", update);
    };
  }, [key]);
  const save = (patch: Pref) => {
    try {
      localStorage.setItem(key, JSON.stringify({ ...read(), ...patch }));
      window.dispatchEvent(new Event(changed));
    } catch {
      enqueueSnackbar("此浏览器无法保存悬浮窗偏好", { variant: "warning" });
    }
  };
  return { pref, save };
}
export function AssistantPreference() {
  const { pref, save } = useAssistantPref();
  return (
    <Box>
      <FormControlLabel
        label="显示 AI 悬浮窗"
        control={<Switch checked={!pref.hidden} onChange={(e) => save({ hidden: !e.target.checked })} />}
      />
      <Typography variant="body2" color="text.secondary" mb={1.5}>
        站点开启后生效。图标和位置仅保存在当前浏览器，按账号区分。
      </Typography>
      {!pref.hidden && (
        <Stack spacing={1}>
          <Stack direction="row" alignItems="center" spacing={1}>
            {pref.icon && <AssistantIcon icon={pref.icon} size={32} />}
            <Typography variant="body2">{pref.icon ? "个人图标" : "跟随站点图标"}</Typography>
            <Button size="small" onClick={() => save({ icon: undefined, x: undefined, y: undefined })}>
              恢复默认图标和位置
            </Button>
          </Stack>
          <IconPicker icon={pref.icon ?? "site"} onChange={(icon) => save({ icon })} />
        </Stack>
      )}
    </Box>
  );
}
