import { FormControlLabel, Stack, Switch, TextField, Typography } from "@mui/material";
import { useState } from "react";
import type { CheckInRules } from "../../api/checkin";
import { Card, row, Run, success, useAPI, useLoad, Wait } from "./Shared";

const path = "/admin/drive/checkin";

export function CheckInAdmin() {
  const state = useLoad<CheckInRules>(path);
  return (
    <Card title="每日签到" sub="用户登录后可在首页签到，每人每天一次，北京时间零点重置。">
      {state.value ? <CheckInForm initial={state.value} /> : <Wait state={state} />}
    </Card>
  );
}

function CheckInForm({ initial }: { initial: CheckInRules }) {
  const api = useAPI();
  const [rules, setRules] = useState(initial);
  const { min_points: min, max_points: max } = rules;
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 100000;
  const reversed = valid(min) && valid(max) && min > max;
  const fields = [
    ["min_points", "最低积分"],
    ["max_points", "最高积分"],
  ] as const;
  return (
    <>
      <FormControlLabel
        control={<Switch checked={rules.enabled} onChange={(_, enabled) => setRules({ ...rules, enabled })} />}
        label="开启首页签到"
      />
      <Stack {...row}>
        {fields.map(([field, label]) => (
          <TextField
            key={field}
            fullWidth
            label={label}
            type="number"
            value={Number.isNaN(rules[field]) ? "" : rules[field]}
            inputProps={{ min: 1, max: 100000, step: 1 }}
            onChange={(e) => setRules({ ...rules, [field]: e.target.value === "" ? NaN : Number(e.target.value) })}
            error={!valid(rules[field]) || reversed}
            helperText={
              !valid(rules[field])
                ? "请输入 1 至 100000 的整数"
                : reversed && field === "max_points"
                  ? "最高积分不能低于最低积分"
                  : undefined
            }
          />
        ))}
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {!rules.enabled
          ? "关闭后将隐藏首页签到入口，已发放的积分会保留。"
          : valid(min) && valid(max) && !reversed && min === max
            ? `每次签到固定发放 ${min} 积分。调整设置后，今天已签到的用户无法重复领取。`
            : "每次在上下限之间随机发放整数积分，包含两端。两个数相同时固定发放。"}
      </Typography>
      <Run
        disabled={!valid(min) || !valid(max) || reversed}
        on={async () => {
          await api(path, rules, "PUT");
          success("签到设置已保存");
        }}
      >
        保存签到设置
      </Run>
    </>
  );
}
