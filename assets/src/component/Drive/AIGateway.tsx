import {
  Box,
  Button,
  Stack,
  FormControlLabel,
  TextField,
  Switch,
  Typography,
  IconButton,
  Divider,
} from "@mui/material";
import { AddRounded, ArrowUpwardRounded, ArrowDownwardRounded, DeleteOutlineRounded } from "@mui/icons-material";
import { AssistantIcon, AssistantStyle, IconPicker } from "./AssistantIcon";
import { row } from "./Shared";

export type Backup = {
  ID: string;
  Base: string;
  Model: string;
  Disabled: boolean;
  Keys: string[];
  KeyCount: number;
  draft?: string;
  localID?: string;
};

export function Backups({ lines, change }: { lines: Backup[]; change: (lines: Backup[]) => void }) {
  function move(i: number, by: number) {
    const next = lines.slice();
    next.splice(i + by, 0, ...next.splice(i, 1));
    change(next);
  }
  return (
    <>
      <Divider />
      <Stack direction="row" alignItems="center" justifyContent="space-between">
        <Typography fontWeight={600}>备用线路 · {lines.length} / 5</Typography>
        <Button
          disabled={lines.length >= 5}
          size="small"
          startIcon={<AddRounded />}
          onClick={() =>
            change([
              ...lines,
              { ID: "", Base: "", Model: "", Disabled: false, Keys: [], KeyCount: 0, localID: crypto.randomUUID() },
            ])
          }
        >
          添加备用线路
        </Button>
      </Stack>
      {lines.map((line, i) => {
        const update = (patch: Partial<Backup>) => change(lines.map((l, k) => (i === k ? { ...l, ...patch } : l)));
        return (
          <Stack
            key={line.ID || line.localID}
            spacing={1.75}
            sx={{ border: 1, borderColor: "divider", borderRadius: 2, p: 1.75 }}
          >
            <Stack direction="row" alignItems="center" flexWrap="wrap">
              <FormControlLabel
                sx={{ flexGrow: 1 }}
                control={
                  <Switch
                    size="small"
                    checked={!line.Disabled}
                    onChange={(e) => update({ Disabled: !e.target.checked })}
                  />
                }
                label={"备用线路 " + (i + 1)}
              />
              <IconButton size="small" aria-label="上移线路" disabled={!i} onClick={() => move(i, -1)}>
                <ArrowUpwardRounded fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                aria-label="下移线路"
                disabled={i === lines.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDownwardRounded fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                aria-label="删除线路"
                onClick={() => {
                  if (!line.ID || confirm("保存后将移除此线路和密钥，确定删除？"))
                    change(lines.filter((_, k) => i !== k));
                }}
              >
                <DeleteOutlineRounded fontSize="small" />
              </IconButton>
            </Stack>
            <Stack {...row}>
              <TextField
                fullWidth
                size="small"
                label="备用 API 地址，含 /v1"
                value={line.Base}
                onChange={(e) => update({ Base: e.target.value })}
              />
              <TextField
                fullWidth
                size="small"
                label="备用模型 ID"
                value={line.Model}
                onChange={(e) => update({ Model: e.target.value })}
              />
            </Stack>
            <TextField
              autoComplete="off"
              label="备用密钥池"
              multiline
              minRows={2}
              size="small"
              value={line.draft ?? ""}
              onChange={(e) => update({ draft: e.target.value })}
              helperText={"已保存 " + line.KeyCount + " 个。每行一个，留空保留，更换地址需重填。"}
              sx={{ "& textarea": { WebkitTextSecurity: "disc" } }}
            />
          </Stack>
        );
      })}
    </>
  );
}

export function AssistantOptions({
  value,
  change,
}: {
  value: AssistantStyle;
  change: (style: AssistantStyle) => void;
}) {
  return (
    <>
      <Divider />
      <FormControlLabel
        label="开启 AI 悬浮窗"
        control={<Switch checked={value.Enabled} onChange={(e) => change({ ...value, Enabled: e.target.checked })} />}
      />
      {value.Enabled && (
        <>
          <Box sx={{ bgcolor: "action.hover", p: 2.5, borderRadius: 2 }}>
            <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center">
              <Typography
                variant="body2"
                sx={{
                  bgcolor: "background.paper",
                  px: 2,
                  py: 1.25,
                  borderRadius: 3,
                  boxShadow: 1,
                  overflowWrap: "anywhere",
                }}
              >
                {value.Greeting || "随时为你服务"}
              </Typography>
              <AssistantIcon icon={value.Icon} />
            </Stack>
          </Box>
          <TextField
            label="悬浮提示语"
            placeholder="随时为你服务"
            value={value.Greeting}
            inputProps={{ maxLength: 30 }}
            onChange={(e) => change({ ...value, Greeting: e.target.value })}
            helperText="开启网关后登录用户可见，用户可在个人偏好中更换图标或隐藏。"
          />
          <IconPicker icon={value.Icon} onChange={(Icon) => change({ ...value, Icon })} />
        </>
      )}
    </>
  );
}
