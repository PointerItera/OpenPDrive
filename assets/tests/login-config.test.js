import { afterEach, expect, it, vi } from "vitest";
import { configureStore } from "@reduxjs/toolkit";

const request = vi.hoisted(() => vi.fn());
vi.mock("../src/api/api.ts", () => ({ getSiteConfig: () => () => request() }));
vi.mock("../src/api/request.ts", () => ({ AppError: class AppError extends Error {} }));
const session = vi.hoisted(() => vi.fn(() => null));
vi.mock("../src/session", () => ({ default: { currentLoginOrNull: session } }));

async function openPage(payload) {
  vi.resetModules();
  const node = document.createElement("script");
  node.type = "application/json";
  node.id = "opd-login-config";
  node.textContent = payload;
  document.head.append(node);
  const { default: reducer, ConfigLoadState } = await import("../src/redux/siteConfigSlice.ts");
  const { loadSiteConfig, ensureViewerSettings } = await import("../src/redux/thunks/site.ts");
  const store = configureStore({ reducer: { siteConfig: reducer } });
  return {
    state: () => store.getState().siteConfig.login,
    refresh: () => store.dispatch(loadSiteConfig("login")),
    explorer: () => store.getState().siteConfig.explorer,
    files: () => store.dispatch(loadSiteConfig("explorer")),
    preview: () => store.dispatch(ensureViewerSettings()),
    status: ConfigLoadState,
  };
}

afterEach(() => {
  document.getElementById("opd-login-config")?.remove();
  localStorage.clear();
  request.mockReset();
  session.mockReset();
});

it("shares the pending settings across home, files and an early preview", async () => {
  const page = await openPage("{}");
  let finish;
  request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const loading = [page.files(), page.files(), page.preview()];
  expect(request).toHaveBeenCalledTimes(1);
  finish({ icons: "[]" });
  expect(await Promise.all(loading)).toEqual([true, true, true]);
  expect(await page.preview()).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
});

it("uses cached settings through two failed refreshes and recovers on retry", async () => {
  localStorage.setItem("siteConfigCache_explorer", '{"max_batch_size":5}');
  const page = await openPage("{}");
  request.mockRejectedValue(new Error("timeout"));
  const loading = page.files();
  expect(await page.preview()).toBe(true);
  expect(await loading).toBe(false);
  expect(page.explorer().loaded).toBe(page.status.CacheHit);
  expect(page.explorer().config.max_batch_size).toBe(5);
  request.mockResolvedValue({ max_batch_size: 10 });
  expect(await page.files()).toBe(true);
  expect(page.explorer().config.max_batch_size).toBe(10);
});

it("recovers preview after an uncached failure", async () => {
  const page = await openPage("{}");
  request.mockRejectedValue(new Error("offline"));
  expect(await page.files()).toBe(false);
  expect(page.explorer().loaded).toBe(page.status.Failed);
  request.mockResolvedValue({ max_batch_size: 10 });
  expect(await page.preview()).toBe(true);
  expect(page.explorer().loaded).toBe(page.status.Loaded);
});

it("does not share stale settings across a login", async () => {
  const page = await openPage("{}");
  let finish;
  request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const first = page.files();
  session.mockReturnValue({ user: { id: "second" } });
  request.mockResolvedValue({ max_batch_size: 20 });
  expect(await page.files()).toBe(true);
  finish({ max_batch_size: 10 });
  expect(await first).toBe(false);
  expect(page.explorer().config.max_batch_size).toBe(20);
});

it("renders with the public config before a response, even when both requests time out", async () => {
  localStorage.setItem("siteConfigCache_login", JSON.stringify({ register_enabled: true }));
  const page = await openPage('{"login_captcha":true}');
  request.mockRejectedValue(new Error("timeout"));
  const refresh = page.refresh();
  expect(page.state()).toEqual({ loaded: page.status.CacheHit, config: { login_captcha: true } });
  expect(await refresh).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
  expect(page.state().loaded).toBe(page.status.CacheHit);
  expect(page.state().config.register_enabled).toBeUndefined();
});

it("discards HTML instead of corrupting settings and uses the next successful refresh", async () => {
  const page = await openPage("{}");
  request.mockResolvedValue("<html><script></script></html>");
  expect(await page.refresh()).toBe(false);
  expect(page.state().config).toEqual({});
  request.mockResolvedValue({ authn: true });
  expect(await page.refresh()).toBe(true);
  expect(page.state()).toEqual({ loaded: page.status.Loaded, config: { authn: true } });
});

it("offers retry if the server has no inline settings and no API response", async () => {
  const page = await openPage("{publicLoginConfig}");
  request.mockRejectedValue(new Error("offline"));
  expect(await page.refresh()).toBe(false);
  expect(page.state().loaded).toBe(page.status.Failed);
  request.mockResolvedValue({ login_captcha: true });
  expect(await page.refresh()).toBe(true);
  expect(page.state().loaded).toBe(page.status.Loaded);
});

it("rejects unrecognized or malformed settings and falls back to valid local settings", async () => {
  localStorage.setItem("siteConfigCache_login", '{"authn":true}');
  const page = await openPage('{"register_enabled":"true","user":{"id":1}}');
  expect(page.state().config).toEqual({ authn: true });
});
