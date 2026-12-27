import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CheckInAdmin } from "../src/component/Drive/CheckInAdmin";
import { CheckInButton } from "../src/component/Pages/Cloud/CheckInButton";
import { Poem } from "../src/component/Pages/Cloud/Poem";

const request = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
vi.mock("notistack", () => ({ enqueueSnackbar: notify }));
vi.mock("@mui/icons-material", () => ({
  CheckRounded: () => null,
  EventAvailableOutlined: () => null,
  RefreshRounded: () => null,
}));
vi.mock("../src/api/request", () => ({ defaultOpts: {}, send: (path: string, opts: unknown) => ({ path, opts }) }));
vi.mock("../src/redux/hooks", () => ({ useAppDispatch: () => request }));
vi.mock("../src/component/Pages/PageContainer", () => ({ default: () => null }));
vi.mock("../src/router/PageTitle", () => ({ default: () => null }));

const rules = { enabled: true, min_points: 1, max_points: 5 };
const today = { rules, points: 0, awarded: false, reset_in_ms: 2000 };
let host: HTMLDivElement;
let root: Root;
const button = () => host.querySelector("button")!;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  request.mockReset();
  notify.mockReset();
  vi.useRealTimers();
});

it("claims once and refreshes at server midnight", async () => {
  vi.useFakeTimers();
  request
    .mockResolvedValueOnce(today)
    .mockResolvedValueOnce({ ...today, points: 4, awarded: true })
    .mockResolvedValueOnce(today);
  await act(async () => root.render(<CheckInButton />));
  expect(button().textContent).toContain("签到领积分");
  await act(async () => {
    button().click();
    button().click();
  });
  expect(button().textContent).toContain("已签到 +4");
  expect(notify).toHaveBeenCalledWith("签到成功，获得 4 积分", { variant: "success" });
  expect(button().disabled).toBe(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2300);
  });
  expect(button().disabled).toBe(false);
  expect(request.mock.calls.map(([req]) => req.opts.method)).toEqual(["GET", "POST", "GET"]);
});

it("reads the ledger after an uncertain response and hides the control when paused", async () => {
  request
    .mockResolvedValueOnce(today)
    .mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValueOnce({ ...today, points: 3 })
    .mockResolvedValueOnce({ ...today, rules: { ...rules, enabled: false } });
  await act(async () => root.render(<CheckInButton />));
  await act(async () => button().click());
  expect(button().textContent).toContain("重试签到状态");
  await act(async () => button().click());
  expect(request.mock.calls[2][0].opts.method).toBe("GET");
  expect(button().textContent).toContain("已签到 +3");
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(button()).toBeNull();
});

it("validates the admin range and saves a fixed reward", async () => {
  request.mockResolvedValue(rules);
  await act(async () => root.render(<CheckInAdmin />));
  const min = host.querySelector<HTMLInputElement>('input[type="number"]')!;
  function edit(value: string) {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(min, value);
      min.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  for (const value of ["", "-1", "2.5", "6"]) {
    edit(value);
    expect(button().disabled).toBe(true);
  }
  edit("5");
  expect(host.textContent).toContain("固定发放 5 积分");
  await act(async () => button().click());
  expect(request).toHaveBeenLastCalledWith({
    path: "/admin/drive/checkin",
    opts: expect.objectContaining({ method: "PUT", data: { ...rules, min_points: 5 } }),
  });
});

it("rotates verses locally, supports manual changes and requests no network data", () => {
  vi.useFakeTimers();
  act(() => root.render(<Poem />));
  const first = host.textContent;
  act(() => {
    vi.advanceTimersByTime(20000);
  });
  expect(host.textContent).not.toBe(first);
  const second = host.textContent;
  act(() => button().click());
  expect(host.textContent).not.toBe(second);
  expect(request).not.toHaveBeenCalled();
});
