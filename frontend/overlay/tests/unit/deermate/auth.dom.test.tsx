import { afterEach, expect, rs, test } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import SetupPage from "@/app/(auth)/setup/page";
import { AuthFrame } from "@/components/deermate/auth-frame";
import { zhCN } from "@/core/i18n/locales/zh-CN";

const changeLocale = rs.fn();
let currentPathname = "/login";

rs.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

rs.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({
    push: rs.fn(),
    replace: rs.fn(),
  }),
}));

rs.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", setTheme: rs.fn() }),
}));

rs.mock("@/core/i18n/hooks", () => ({
  useI18n: () => ({
    locale: "zh-CN",
    t: zhCN,
    changeLocale,
  }),
}));

rs.mock("@/core/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: null,
    isAuthenticated: false,
  }),
}));

rs.mock("@/core/auth/setup", () => ({
  fetchSetupStatus: () => Promise.resolve({ needs_setup: true }),
  isSystemAlreadyInitializedError: () => false,
}));

afterEach(() => {
  cleanup();
  changeLocale.mockClear();
  currentPathname = "/login";
});

test("AuthFrame renders split-screen showcase vector topology, locale switch, and /docs/guide/overview link", () => {
  render(
    <AuthFrame>
      <div>Form body</div>
    </AuthFrame>,
  );

  expect(screen.getByTestId("auth")).toBeTruthy();
  expect(screen.getByTestId("auth-card").textContent).toContain("Form body");
  expect(screen.getByTestId("auth-home-link").getAttribute("href")).toBe("/");
  expect(screen.getByTestId("auth-showcase").textContent).toContain(
    "私人助手 · 双轨对话",
  );
  expect(screen.getByTestId("auth-showcase").textContent).toContain(
    "长期记忆 · 遗忘屏障",
  );
  expect(screen.getByTestId("auth-showcase").textContent).toContain(
    "受权设备 · 独立可验",
  );

  const docsLink = screen.getByRole("link", { name: /阅读产品文档/ });
  expect(docsLink.getAttribute("href")).toBe("/docs/guide/overview");

  fireEvent.click(screen.getByRole("button", { name: "切换界面语言" }));
  expect(changeLocale).toHaveBeenCalledWith("en-US");
});

test("SetupPage renders localized Chinese owner initialization copy inside split-screen showcase", async () => {
  currentPathname = "/setup";
  render(
    <AuthFrame>
      <SetupPage />
    </AuthFrame>,
  );

  await screen.findByRole("heading", { name: "创建管理员账号" });
  expect(screen.getByLabelText("管理员邮箱")).toBeTruthy();
  expect(screen.getByLabelText("设置密码")).toBeTruthy();
  expect(screen.getByLabelText("确认密码")).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "创建管理员并进入工作台" }),
  ).toBeTruthy();
  expect(screen.getByTestId("auth-showcase").textContent).toContain(
    "OWNER INITIALIZATION",
  );
});
