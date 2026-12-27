import { RefreshRounded } from "@mui/icons-material";
import { Box, IconButton, Stack, Tooltip, useMediaQuery } from "@mui/material";
import { useEffect, useState } from "react";

const poems = [
  ["行到水穷处，坐看云起时。", "王维", "终南别业"],
  ["海上生明月，天涯共此时。", "张九龄", "望月怀远"],
  ["潮平两岸阔，风正一帆悬。", "王湾", "次北固山下"],
  ["明月松间照，清泉石上流。", "王维", "山居秋暝"],
  ["星垂平野阔，月涌大江流。", "杜甫", "旅夜书怀"],
  ["白日依山尽，黄河入海流。", "王之涣", "登鹳雀楼"],
  ["浮云游子意，落日故人情。", "李白", "送友人"],
  ["天意怜幽草，人间重晚晴。", "李商隐", "晚晴"],
  ["野旷天低树，江清月近人。", "孟浩然", "宿建德江"],
  ["掬水月在手，弄花香满衣。", "于良史", "春山夜月"],
  ["山随平野尽，江入大荒流。", "李白", "渡荆门送别"],
  ["好雨知时节，当春乃发生。", "杜甫", "春夜喜雨"],
] as const;

export function Poem() {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * poems.length));
  const [paused, setPaused] = useState(false);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [verse, author, title] = poems[index];
  const source = author + "《" + title + "》";
  const next = () => setIndex((i) => (i + 1) % poems.length);

  useEffect(() => {
    if (reducedMotion || paused) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) next();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [reducedMotion, paused]);

  return (
    <Stack
      direction="row"
      alignItems="center"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      sx={{ width: "fit-content", maxWidth: "100%", mt: { xs: 0.75, sm: 0.35 }, minHeight: 30 }}
    >
      <Box
        key={index}
        sx={{
          display: "flex",
          alignItems: "baseline",
          fontSize: { xs: 13, sm: 15 },
          letterSpacing: ".035em",
          opacity: 0.9,
          "@media (prefers-reduced-motion: no-preference)": {
            "@keyframes verseIn": { from: { opacity: 0, transform: "translateY(3px)" } },
            animation: "verseIn .48s ease-out",
          },
        }}
      >
        <span>{verse}</span>
        <Box
          component="span"
          sx={{
            display: { xs: "none", sm: "inline" },
            "@container (max-width: 540px)": { display: "none" },
            ml: 1,
            opacity: 0.78,
            fontSize: 13,
            letterSpacing: 0,
          }}
        >
          {source}
        </Box>
      </Box>
      <Tooltip title={source + " · 换一句"}>
        <IconButton
          aria-label="换一句诗"
          size="small"
          color="inherit"
          onClick={next}
          sx={{
            width: 30,
            height: 30,
            opacity: 0.7,
            "&:hover, &:focus-visible": { opacity: 1 },
            "@media (prefers-reduced-motion: no-preference)": {
              "& svg": { transition: "transform .32s" },
              "&:hover svg": { transform: "rotate(90deg)" },
            },
          }}
        >
          <RefreshRounded sx={{ fontSize: 17 }} />
        </IconButton>
      </Tooltip>
    </Stack>
  );
}
