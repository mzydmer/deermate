import { afterEach, expect, rs, test } from "@rstest/core";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import LoginPage from "@/app/(auth)/login/page";
import SetupPage from "@/app/(auth)/setup/page";
import { AuthFrame } from "@/components/deermate/auth-frame";
import { saveRememberLoginPreference } from "@/core/auth/remember-login";
import { zhCN } from "@/core/i18n/locales/zh-CN";

const changeLocale = rs.fn();
const fetchSetupStatusMock = rs.fn(async () => ({ needs_setup: true }));
let currentPathname = "/login";

rs.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} data-prefetch={prefetch} {...rest}>
      {children}
    </a>
  ),
}));

rs.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useSearchParams: () => new URLSearchParams(),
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
  AuthDisabledContext: React.createContext(false),
  useAuth: () => ({
    user: null,
    isAuthenticated: false,
  }),
}));

rs.mock("@/core/auth/setup", () => ({
  canCreateRegularAccount: () => false,
  fetchSetupStatus: () => fetchSetupStatusMock(),
  isSystemAlreadyInitializedError: () => false,
}));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  changeLocale.mockClear();
  fetchSetupStatusMock.mockReset();
  fetchSetupStatusMock.mockResolvedValue({ needs_setup: true });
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
    "私人助手 · 边聊边做",
  );
  expect(screen.getByTestId("auth-showcase").textContent).toContain(
    "长期记忆 · 随时可忘",
  );
  expect(screen.getByTestId("auth-showcase").textContent).toContain(
    "授权设备 · 结果可验",
  );

  const docsLink = screen.getByRole("link", { name: /阅读产品文档/ });
  expect(docsLink.getAttribute("href")).toBe("/docs/guide/overview");
  expect(docsLink.dataset.prefetch).toBe("false");
  expect(screen.getByTestId("auth-home-link").dataset.prefetch).toBe("false");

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

test("LoginPage SSR HTML keeps email and password inputs enabled while gating submit until hydration", () => {
  const ssrHtml = renderToStaticMarkup(<LoginPage />);
  const wrapper = document.createElement("div");
  wrapper.innerHTML = ssrHtml;

  const email = wrapper.querySelector<HTMLInputElement>("#email");
  const password = wrapper.querySelector<HTMLInputElement>("#password");
  const submit = wrapper.querySelector<HTMLButtonElement>("button[type='submit']");

  expect(email).toBeTruthy();
  expect(email?.hasAttribute("disabled")).toBe(false);
  expect(password).toBeTruthy();
  expect(password?.hasAttribute("disabled")).toBe(false);
  expect(submit).toBeTruthy();
  expect(submit?.hasAttribute("disabled")).toBe(true);
});

test("LoginPage enables inputs immediately and preserves remembered email after hydration", async () => {
  fetchSetupStatusMock.mockResolvedValue({ needs_setup: false });
  saveRememberLoginPreference({
    rememberMe: true,
    email: "saved@deermate.dev",
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = rs.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ providers: [] }),
  }) as unknown as typeof fetch;

  try {
    render(<LoginPage />);
    const email = screen.getByLabelText<HTMLInputElement>("邮箱");
    const password = screen.getByLabelText<HTMLInputElement>("密码");
    expect(email.disabled).toBe(false);
    expect(password.disabled).toBe(false);
    await waitFor(() => {
      expect(email.value).toBe("saved@deermate.dev");
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("LoginPage mount effect preserves pre-hydration typed DOM value over remembered email", async () => {
  fetchSetupStatusMock.mockResolvedValue({ needs_setup: false });
  saveRememberLoginPreference({
    rememberMe: true,
    email: "old@deermate.dev",
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = rs.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ providers: [] }),
  }) as unknown as typeof fetch;

  try {
    const ssrHtml = renderToStaticMarkup(<LoginPage />);
    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);
    const preHydrationEmail = container.querySelector<HTMLInputElement>("#email")!;
    const preHydrationPassword = container.querySelector<HTMLInputElement>("#password")!;
    preHydrationEmail.value = "typed-early@deermate.dev";
    preHydrationPassword.value = "early-pass-123";

    render(<LoginPage />, { container, hydrate: true });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>("邮箱").value).toBe(
        "typed-early@deermate.dev",
      );
      expect(screen.getByLabelText<HTMLInputElement>("密码").value).toBe(
        "early-pass-123",
      );
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
