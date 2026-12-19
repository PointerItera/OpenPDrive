import { AddRounded, KeyboardArrowDownRounded, DescriptionOutlined } from "@mui/icons-material";
import { alpha, Box, Button, Collapse, Container, Stack, Typography } from "@mui/material";
import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { CloudPage, Composer, examples, Suggestions } from "./CloudShared.tsx";
import SparkleFilled from "../../Icons/SparkleFilled.tsx";
import SessionManager from "../../../session";
import { Live } from "../../Drive/Live";

function Answer({ question }: { question: string }) {
  const [expanded, setExpanded] = useState(false);
  const quoteId = useId();
  const result =
    examples.find((e) => e.prompt === question) ??
    [examples[2], examples[1], examples[0]].find((e) => e.match.test(question));
  return (
    <Stack spacing={2} sx={{ mb: 4 }}>
      <Typography
        sx={(theme) => ({
          alignSelf: "end",
          py: 1.35,
          px: 2,
          maxWidth: "90%",
          borderRadius: "18px 18px 4px 18px",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          bgcolor: alpha(theme.palette.primary.main, 0.11),
        })}
      >
        {question}
      </Typography>
      <Stack direction="row" gap={1.25} alignItems="flex-start">
        <SparkleFilled color="primary" sx={{ mt: 0.35 }} />
        <Box sx={{ minWidth: 0 }}>
          <Typography fontWeight={600} lineHeight={1.8}>
            指向 AI
          </Typography>
          <Typography mt={0.75} lineHeight={1.85}>
            {result?.answer ?? "示例资料中没有找到答案。你可以试试总结产品手册、对比版本或提取会议待办。"}
          </Typography>
          {result && (
            <Box sx={{ mt: 1.5, border: 1, borderColor: "divider", borderRadius: 1, overflow: "hidden" }}>
              <Button
                fullWidth
                startIcon={<DescriptionOutlined />}
                endIcon={<KeyboardArrowDownRounded sx={{ transform: expanded ? "rotate(180deg)" : "none" }} />}
                sx={{
                  textAlign: "left",
                  justifyContent: "flex-start",
                  px: 2,
                  py: 1,
                  "& .MuiButton-endIcon": { ml: "auto" },
                }}
                aria-expanded={expanded}
                aria-controls={quoteId}
                onClick={() => setExpanded(!expanded)}
              >
                {result.source} · {expanded ? "收起原文" : "查看原文"}
              </Button>
              <Collapse id={quoteId} in={expanded}>
                <Typography
                  component="blockquote"
                  variant="body2"
                  color="text.secondary"
                  sx={{ px: 2, pb: 1.75, lineHeight: 1.8 }}
                >
                  {result.quote}
                </Typography>
              </Collapse>
            </Box>
          )}
        </Box>
      </Stack>
    </Stack>
  );
}

function Conversation({ initial }: { initial?: string }) {
  const [questions, setQuestions] = useState<string[]>(initial ? [initial] : []);
  const navigate = useNavigate();
  const scroll = useRef<HTMLDivElement>(null);
  const ask = (text: string) => setQuestions((q) => [...q, text]);
  const started = questions.length > 0;
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [questions]);
  return (
    <>
      <Stack
        direction="row"
        alignItems="center"
        sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderBottom: 1, borderColor: "divider", gap: 1 }}
      >
        <SparkleFilled color="primary" />
        <Typography component="h1" fontWeight={600} sx={{ flex: 1, fontSize: { xs: 16, sm: 18 } }}>
          AI 资料问答
        </Typography>
        <Button
          size="small"
          variant="outlined"
          startIcon={<AddRounded />}
          onClick={() => {
            setQuestions([]);
            navigate("/ai", { replace: true, state: null });
          }}
        >
          新对话
        </Button>
      </Stack>
      <Box ref={scroll} sx={{ overflow: "auto", flex: 1, display: "flex", flexDirection: "column" }}>
        <Container maxWidth={false} sx={{ maxWidth: 768, py: 3, my: started ? 0 : "auto" }}>
          {!started ? (
            <Stack spacing={2} alignItems="center" textAlign="center">
              <Box component="img" src="/static/img/logo192.png" alt="" width={72} />
              <Typography variant="h5" fontWeight={600}>
                想了解哪份资料？
              </Typography>
              <Typography color="text.secondary" variant="body2">
                试试从《轻行系列产品手册》和《产品周会纪要》里找答案。
              </Typography>
              <Suggestions ask={ask} />
            </Stack>
          ) : (
            <Box role="log">
              {questions.map((question, i) => (
                <Answer question={question} key={i} />
              ))}
            </Box>
          )}
        </Container>
      </Box>
      <Container maxWidth={false} sx={{ maxWidth: 768, pt: 1.5, pb: 2 }}>
        <Composer ask={ask} followUp={started} />
        <Typography align="center" color="text.secondary" display="block" variant="caption" sx={{ mt: 1.25 }}>
          当前使用预设回答，不会读取你的网盘文件。
        </Typography>
      </Container>
    </>
  );
}

export function QuestionsPage() {
  const location = useLocation();
  const question = location.state?.question;
  return (
    <CloudPage title="AI 资料问答">
      {SessionManager.currentLoginOrNull() ? (
        <Live key={location.key} initial={typeof question === "string" ? question : undefined} />
      ) : (
        <Conversation key={location.key} initial={typeof question === "string" ? question : undefined} />
      )}
    </CloudPage>
  );
}
