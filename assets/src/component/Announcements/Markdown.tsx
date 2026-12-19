import { Box } from "@mui/material";
import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import DOMPurify from "dompurify";
import { useMemo } from "react";

export default function Markdown({ body }: { body: string }) {
  const html = useMemo(() => {
    // Raw HTML stays disabled. Restrict output to Markdown elements only.
    const parsed = micromark(body, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });
    const fragment = DOMPurify.sanitize(parsed, {
      ALLOWED_TAGS: [
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "p",
        "br",
        "hr",
        "em",
        "strong",
        "a",
        "img",
        "ul",
        "ol",
        "li",
        "blockquote",
        "pre",
        "code",
        "del",
        "table",
        "thead",
        "tbody",
        "tr",
        "th",
        "td",
        "sup",
        "section",
        "input",
      ],
      ALLOWED_ATTR: ["href", "src", "alt", "title", "align", "start", "type", "disabled", "checked"],
      RETURN_DOM_FRAGMENT: true,
    });
    for (const a of fragment.querySelectorAll("a")) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
    for (const img of fragment.querySelectorAll("img")) img.referrerPolicy = "no-referrer";
    const box = document.createElement("div");
    box.append(fragment);
    return box.innerHTML;
  }, [body]);
  return (
    <Box
      sx={{
        typography: "body2",
        lineHeight: 1.8,
        overflowWrap: "anywhere",
        overflowX: "auto",
        "& > :first-child": { mt: 0 },
        "& > :last-child": { mb: 0 },
        "& h1": { fontSize: "1.4rem" },
        "& h2": { fontSize: "1.2rem" },
        "& h3": { fontSize: "1.05rem" },
        "& a": { color: "primary.main" },
        "& img": { maxWidth: "100%", height: "auto", borderRadius: 1 },
        "& ul, & ol": { pl: 3 },
        "& blockquote": { m: 0, pl: 2, borderLeft: 3, borderColor: "primary.main", color: "text.secondary" },
        "& pre, & code": { bgcolor: "action.hover", borderRadius: 1, p: 0.4 },
        "& pre": { overflowX: "auto", p: 1.5 },
        "& pre code": { bgcolor: "transparent", p: 0 },
        "& table": { borderCollapse: "collapse", width: "100%" },
        "& th, & td": { border: 1, borderColor: "divider", px: 1.5, py: 0.75 },
        "& th": { bgcolor: "action.hover" },
        "& hr": { border: 0, borderTop: 1, borderColor: "divider" },
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
