import { useEffect, useRef, useState } from "react";
import { Box, ButtonBase, Fade, Portal, Typography } from "@mui/material";
import { useLocation } from "react-router-dom";
import { AssistantIcon, AssistantStyle, useAssistantPref } from "./AssistantIcon";
import { Live } from "./Live";
import { useLoad } from "./Shared";

const edge = 14,
  size = 52;
const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });
const bound = (n: number, max: number) => Math.min(Math.max(n, edge), Math.max(edge, max - size - edge));

export default function FloatingAI() {
  const { pref, save } = useAssistantPref();
  const { value } = useLoad<AssistantStyle>("/drive/assistant");
  const path = useLocation().pathname;
  const [screen, resize] = useState(viewport);
  const [open, toggle] = useState(false);
  const [started, start] = useState(false);
  const [hint, tell] = useState(true);
  const [moving, move] = useState<{ x: number; y: number }>();
  const launcher = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; dx: number; dy: number; moved: boolean }>();
  const x = bound(moving?.x ?? pref.x ?? screen.w - 82, screen.w);
  const y = bound(moving?.y ?? pref.y ?? screen.h - 135, screen.h);
  const close = () => {
    toggle(false);
    launcher.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const update = () => resize(viewport());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  useEffect(() => {
    if (!value?.Enabled) return;
    const timer = window.setTimeout(() => tell(false), 4600);
    return () => clearTimeout(timer);
  }, [value]);
  useEffect(() => {
    toggle(false);
  }, [path, pref.hidden]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);
  const visible = !pref.hidden && !/^\/(ai|join|admin)(\/|$)/.test(path);
  if (!value?.Enabled) return null;
  const icon = pref.icon || value.Icon;
  const w = Math.min(388, screen.w - 24);
  const h = Math.min(564, screen.h - 32);
  const left = Math.max(12, Math.min(screen.w - w - 12, x > screen.w / 2 ? x + size - w : x));
  const top = Math.max(12, Math.min(screen.h - h - 12, y > screen.h / 2 ? y + size - h : y));
  return (
    <Portal>
      <Box
        sx={{
          display: visible ? "block" : "none",
          position: "fixed",
          left: x,
          top: y,
          zIndex: (t) => t.zIndex.drawer - 1,
        }}
      >
        <Fade in={!open} timeout={160}>
          <Box sx={{ position: "relative", width: size, height: size }}>
            <ButtonBase
              ref={launcher}
              aria-label="打开指向 AI"
              aria-expanded={open}
              aria-haspopup="dialog"
              disableRipple
              sx={{
                width: size,
                height: size,
                borderRadius: "50%",
                bgcolor: "background.paper",
                boxShadow: "0 6px 23px #1e65bc38, 0 1px 4px #172c491a",
                touchAction: "none",
                userSelect: "none",
                cursor: moving ? "grabbing" : "grab",
                "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main" },
                "&:hover + .opd-hint, &:focus-visible + .opd-hint": { opacity: 1 },
              }}
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = {
                  id: e.pointerId,
                  x: e.clientX,
                  y: e.clientY,
                  dx: e.clientX - x,
                  dy: e.clientY - y,
                  moved: false,
                };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d || e.pointerId !== d.id || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
                d.moved = true;
                tell(false);
                move({ x: bound(e.clientX - d.dx, screen.w), y: bound(e.clientY - d.dy, screen.h) });
              }}
              onPointerUp={(e) => {
                const d = drag.current;
                if (d?.id !== e.pointerId) return;
                if (d.moved) save({ x: bound(e.clientX - d.dx, screen.w), y: bound(e.clientY - d.dy, screen.h) });
                move(undefined);
              }}
              onPointerCancel={() => {
                drag.current = undefined;
                move(undefined);
              }}
              onClick={(e) => {
                if (e.detail && drag.current?.moved) return;
                tell(false);
                start(true);
                toggle(true);
              }}
            >
              <AssistantIcon icon={icon} size={48} />
            </ButtonBase>
            {!moving && screen.w >= 480 && (
              <Typography
                className="opd-hint"
                variant="body2"
                sx={{
                  position: "absolute",
                  ...(x > screen.w / 2 ? { right: size + 12 } : { left: size + 12 }),
                  top: "50%",
                  transform: "translateY(-50%)",
                  width: "max-content",
                  maxWidth: 178,
                  overflowWrap: "anywhere",
                  bgcolor: "background.paper",
                  color: "text.primary",
                  border: 1,
                  borderColor: "divider",
                  borderRadius: "16px",
                  boxShadow: "0 6px 24px #13699e1c",
                  px: 1.75,
                  py: 1.1,
                  pointerEvents: "none",
                  opacity: hint ? 1 : 0,
                  transition: "opacity .25s",
                }}
              >
                {value.Greeting || "随时为你服务"}
              </Typography>
            )}
          </Box>
        </Fade>
        {started && (
          <Fade in={open && visible} timeout={160}>
            <Box
              role="dialog"
              aria-label="指向 AI 助手"
              sx={{
                position: "fixed",
                top,
                left,
                width: w,
                height: h,
                maxHeight: "calc(100dvh - 24px)",
                borderRadius: "22px",
                bgcolor: "background.paper",
                color: "text.primary",
                overflow: "hidden",
                border: 1,
                borderColor: "divider",
                boxShadow: "0 18px 58px #0f30512b,0 2px 10px #0d395219",
                display: "flex",
                flexDirection: "column",
              }}
            >
              <Live compact={{ icon, close, open: open && visible }} />
            </Box>
          </Fade>
        )}
      </Box>
    </Portal>
  );
}
