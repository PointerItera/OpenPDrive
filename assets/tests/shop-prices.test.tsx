import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PlanPrice } from "../src/component/Operations/PlanPrice";
import { PlanPanel } from "../src/component/Operations/Plans";
import { SpeedAdmin } from "../src/component/Drive/Speed";

const request = vi.hoisted(() => vi.fn());
vi.mock("@mui/icons-material", () => ({
  CheckRounded: () => null,
  EditOutlined: () => null,
  ScheduleRounded: () => null,
}));
vi.mock("../src/api/request", () => ({ send: (path: string, opts: unknown) => ({ path, opts }) }));
vi.mock("../src/redux/hooks", () => ({ useAppDispatch: () => request }));
vi.mock("../src/component/Pages/PageContainer", () => ({ default: () => null }));
vi.mock("../src/router/PageTitle", () => ({ default: () => null }));
vi.mock("../src/session", () => ({ default: { currentLoginOrNull: () => null } }));
vi.mock("../src/session/utils", () => ({ GroupBS: () => ({ enabled: () => false }) }));
vi.mock("../src/api/user", () => ({ GroupPermission: { is_admin: 0 } }));
vi.mock("../src/redux/thunks/site", () => ({ updateSiteConfig: vi.fn() }));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  request.mockReset();
});

it("previews and saves the chosen unit without changing the payment mode", async () => {
  const config = { ShopMode: "both", Enabled: true, Channel: "auto", Minimum: 100, Rate: 100, PID: "12", Key: "" };
  request.mockResolvedValue({ config, saved: true });
  await act(async () => root.render(<SpeedAdmin />));
  const preview = () => host.querySelector('[aria-live="polite"]')!.textContent!;
  expect(preview()).toContain("¥1.99/ 月或 199 积分");
  act(() =>
    host.querySelector<HTMLInputElement>('[aria-labelledby="shop-primary-label"] input[value="points"]')!.click(),
  );
  expect(preview()).toContain("199积分 / 月或 ¥1.99 在线支付");
  await act(async () =>
    Array.from(host.querySelectorAll("button"))
      .find((b) => b.textContent === "保存设置")!
      .click(),
  );
  expect(request).toHaveBeenCalledWith({
    path: "/admin/drive/speed",
    opts: expect.objectContaining({
      method: "PUT",
      data: expect.objectContaining({ ...config, ShopPrimaryPrice: "points" }),
    }),
  });
});

it("shows the alternate price and compares annual savings in the highlighted unit", () => {
  const rates = { points: 210, cents: 199, yearlyPoints: 2000, yearlyCents: 1990 };
  act(() => root.render(<PlanPrice cycle="month" {...rates} />));
  expect(host.querySelector("span")?.textContent).toBe("¥1.99");
  expect(host.textContent).toContain("年付 ¥19.90 或 2,000 积分 · 省 ¥3.98");
  act(() => root.render(<PlanPrice cycle="month" primary="points" {...rates} />));
  expect(host.querySelector("span")?.textContent).toBe("210");
  expect(host.textContent).toContain("年付 2,000 积分 或 ¥19.90 · 省 520 积分");
});

it("applies the server's preference to store cards and still offers both payment options", async () => {
  const plan = { id: 1, group_id: 5, title: "Go", monthly: 210, monthly_cents: 199, yearly: 0, yearly_cents: 0 };
  const member = {
    balance: 500,
    total: 0,
    extra: 0,
    used: 0,
    can_buy: true,
    current_group: 4,
    membership: { group_id: 0, group_name: "", expires_ms: 0 },
  };
  request.mockResolvedValueOnce([{ ...plan, primary_price: "points" }]);
  const panel = (revision: number) => <PlanPanel personal member={member} refresh={vi.fn()} revision={revision} />;
  await act(async () => root.render(panel(1)));
  expect(host.textContent).toContain("210积分 / 月或 ¥1.99 在线支付");
  request.mockResolvedValueOnce([{ ...plan, primary_price: "yuan" }]);
  await act(async () => root.render(panel(2)));
  expect(host.textContent).toContain("¥1.99/ 月或 210 积分");
  await act(async () => host.querySelector("button")!.click());
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("积分支付210 积分");
  expect(dialog.textContent).toContain("在线支付¥1.99");
  expect(dialog.querySelector<HTMLInputElement>('input[value="points"]')!.checked).toBe(true);
});

it("uses available prices for a single method, annual-only plans and one-time storage", () => {
  act(() => root.render(<PlanPrice primary="points" points={0} cents={590} cycle="year" />));
  expect(host.textContent).toBe("¥5.90/ 年");
  act(() => root.render(<PlanPrice primary="yuan" points={450} cents={0} cycle="quota" />));
  expect(host.textContent).toBe("450积分 一次性");
  act(() => root.render(<PlanPrice primary="yuan" points={450} cents={399} cycle="quota" />));
  expect(host.textContent).toBe("¥3.99一次性或 450 积分");
});

it("does not advertise savings between unrelated currencies or for a more expensive year", () => {
  act(() => root.render(<PlanPrice points={0} cents={199} cycle="month" yearlyPoints={500} />));
  expect(host.textContent).toContain("年付 500 积分");
  expect(host.textContent).not.toContain("省");
  act(() => root.render(<PlanPrice points={0} cents={390} cycle="month" yearlyCents={7599} />));
  expect(host.textContent).not.toContain("省");
});
