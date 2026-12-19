import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRouteError } from "react-router-dom";

const moduleFailure =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError/i;

// Only retry a failed initial page load. A reload during in-app navigation could discard an edit or upload.
const initialUrl = window.location.href;
let pageMounted = false;
export function markPageMounted() {
  pageMounted = true;
}

function ErrorBoundary() {
  const error = useRouteError();
  const { t } = useTranslation();
  const message = error instanceof Error ? error.message : String(error ?? "");
  const assetFailed = moduleFailure.test(message);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const loader = document.getElementById("app-loader");
    if (loader) loader.style.display = "none";
    if (!assetFailed || pageMounted || initialUrl !== window.location.href || !navigator.onLine) return;
    const key = "opd:module-retry";
    try {
      const previous = Number(sessionStorage.getItem(key));
      if (Date.now() - previous < 60000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      return;
    }
    setRetrying(true);
    const timer = window.setTimeout(() => window.location.reload(), 600);
    return () => window.clearTimeout(timer);
  }, [assetFailed]);

  return (
    <main
      style={{
        margin: "12vh auto",
        maxWidth: 540,
        padding: 24,
        fontFamily: "MiSans, system-ui, sans-serif",
        overflowWrap: "anywhere",
      }}
    >
      <h2>{retrying ? "正在重新加载页面…" : assetFailed ? "页面资源加载失败" : t("common:renderError")}</h2>
      {!retrying && (
        <>
          {assetFailed && <p>请检查网络连接后重试。如果有正在进行的上传，请等上传结束后再刷新。</p>}
          <div style={{ display: "flex", gap: 20, alignItems: "center", margin: "24px 0" }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                border: 0,
                background: "#1976d2",
                color: "white",
                font: "inherit",
                padding: "8px 20px",
                borderRadius: 10,
                cursor: "pointer",
              }}
            >
              重新加载
            </button>
            <a href="/" style={{ color: "#1976d2" }}>
              返回首页
            </a>
          </div>
          {message && (
            <details>
              <summary style={{ cursor: "pointer" }}>{t("common:errorDetails")}</summary>
              <pre style={{ whiteSpace: "pre-wrap", maxHeight: "40vh", overflow: "auto" }}>
                {error instanceof Error ? error.stack || message : message}
              </pre>
            </details>
          )}
        </>
      )}
    </main>
  );
}
export default ErrorBoundary;
