import { Box, Stack, Typography } from "@mui/material";

export type PrimaryPrice = "yuan" | "points";
export const money = (cents: number) => "¥" + (cents / 100).toFixed(2);
export const amount = (points: number) => points.toLocaleString("zh-CN") + " 积分";
export function quote(points: number, cents: number, primary: PrimaryPrice = "yuan") {
  const prices = [cents ? money(cents) : "", points ? amount(points) : ""];
  return (primary === "points" ? prices.reverse() : prices).filter(Boolean).join(" 或 ");
}

type Props = {
  primary?: PrimaryPrice;
  points: number;
  cents: number;
  cycle: "month" | "year" | "quota";
  yearlyPoints?: number;
  yearlyCents?: number;
};

export function PlanPrice({ primary, points, cents, cycle, yearlyPoints = 0, yearlyCents = 0 }: Props) {
  const showPoints = points > 0 && (!cents || primary === "points");
  const unit = cycle === "quota" ? "一次性" : cycle === "month" ? "/ 月" : "/ 年";
  const annual = showPoints ? yearlyPoints : yearlyCents;
  const saving = annual ? (showPoints ? points : cents) * 12 - annual : 0;
  return (
    <Box sx={{ fontVariantNumeric: "tabular-nums" }}>
      <Stack direction="row" alignItems="baseline" flexWrap="wrap" gap={0.75}>
        <Typography component="span" color="primary" fontWeight={700} fontSize={32} lineHeight={1.25}>
          {showPoints ? points.toLocaleString("zh-CN") : money(cents)}
        </Typography>
        <Typography component="span" variant="body2" color="text.secondary">
          {showPoints ? "积分 " : ""}
          {unit}
        </Typography>
      </Stack>
      {!!points && !!cents && (
        <Typography variant="body2" color="text.secondary" mt={0.5}>
          或 {showPoints ? money(cents) + " 在线支付" : amount(points)}
        </Typography>
      )}
      {cycle === "month" && !!(yearlyPoints || yearlyCents) && (
        <Typography color="text.secondary" variant="body2" mt={0.5}>
          年付 {quote(yearlyPoints, yearlyCents, primary)}
          {saving > 0 && (
            <Box component="span" color="success.main">
              {" "}
              · 省 {showPoints ? amount(saving) : money(saving)}
            </Box>
          )}
        </Typography>
      )}
    </Box>
  );
}
