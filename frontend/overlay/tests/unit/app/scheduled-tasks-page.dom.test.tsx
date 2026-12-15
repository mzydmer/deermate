import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";

const navMocks = rs.hoisted(() => ({
  push: rs.fn(),
  replace: rs.fn(),
}));

rs.mock("next/navigation", () => ({
  usePathname: () => "/workspace/scheduled-tasks",
  useRouter: () => ({ push: navMocks.push, replace: navMocks.replace }),
}));

rs.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
  }) => {
    void prefetch;
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
}));

rs.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", setTheme: rs.fn() }),
}));

rs.mock("@/components/workspace/workspace-sidebar-trigger", () => ({
  WorkspaceSidebarTrigger: () => <button type="button" aria-label="Toggle sidebar" />,
}));

rs.mock("@/components/workspace/settings", () => ({
  openSettingsDialog: rs.fn(),
}));

rs.mock("@/core/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: {
      id: "owner-1",
      email: "owner@example.com",
      display_name: "Owner",
      system_role: "admin",
    },
    isAuthenticated: true,
    isLoading: false,
    logout: rs.fn(),
    refreshUser: rs.fn(),
    applyUser: rs.fn(),
  }),
}));

import ScheduledTasksPage from "@/app/workspace/scheduled-tasks/page";
import {
  triggersAPI,
  type InboxListResponse,
  type NotificationPrefsResponse,
  type TriggerDetailResponse,
  type TriggerRecord,
  type TriggersListResponse,
} from "@/components/deermate/triggers/model";
import { I18nProvider } from "@/core/i18n/context";

function makeTrigger(overrides: Partial<TriggerRecord> = {}): TriggerRecord {
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    id: "trg_alpha",
    title: "Alpha morning digest",
    prompt: "Summarize today's priorities.",
    kind: "new_chat_check",
    schedule_type: "cron",
    fire_at: 0,
    cron_expr: "0 9 * * *",
    timezone: "UTC",
    min_interval_sec: 900,
    start_at: 0,
    end_at: 0,
    misfire_policy: "skip",
    skip_if_running: true,
    autonomy_level: "L1",
    origin: "user_ui",
    state: "active",
    next_fire_at: nowSec + 3600,
    last_fired_at: 0,
    consecutive_errors: 0,
    revision: 1,
    created_at: nowSec - 600,
    updated_at: nowSec - 600,
    ...overrides,
  };
}

function makeListResponse(overrides: Partial<TriggersListResponse> = {}): TriggersListResponse {
  return {
    items: [],
    active_count: 0,
    max_active: 30,
    daily_model_used: 0,
    daily_model_limit: 20,
    daily_reminder_used: 0,
    daily_reminder_limit: 100,
    timezone: "UTC",
    quarantined: false,
    ...overrides,
  };
}

const DEFAULT_PREFS: NotificationPrefsResponse = {
  preferences: {
    quiet_hours_enabled: false,
    quiet_start_local: "22:30",
    quiet_end_local: "08:00",
    allow_urgent_during_quiet: true,
    daily_proactive_cap: 12,
    digest_enabled: false,
    digest_hour_local: 9,
    revision: 1,
    updated_at: 1800000000,
  },
  timezone: "UTC",
  quiet_mode_active: false,
  next_quiet_release_at: 0,
};

const DEFAULT_INBOX: InboxListResponse = {
  items: [],
  unread_count: 0,
  deferred_quiet_count: 0,
  quiet_mode_active: false,
  next_quiet_release_at: 0,
  checked_at: 1800000000,
};

const clients: QueryClient[] = [];

function renderPage(locale: "en-US" | "zh-CN" = "zh-CN") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale={locale}>
        <ScheduledTasksPage />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return client;
}

describe("ScheduledTasksPage (DeerMate P1 overlay)", () => {
  beforeEach(() => {
    rs.spyOn(triggersAPI, "list").mockResolvedValue(makeListResponse());
    rs.spyOn(triggersAPI, "detail").mockImplementation(
      async (_owner, id): Promise<TriggerDetailResponse> => ({
        trigger: makeTrigger({ id }),
        runs: [],
      }),
    );
    rs.spyOn(triggersAPI, "create").mockResolvedValue({ trigger: makeTrigger() });
    rs.spyOn(triggersAPI, "patch").mockResolvedValue({
      trigger: makeTrigger({ state: "paused", revision: 2 }),
    });
    rs.spyOn(triggersAPI, "remove").mockResolvedValue({ deleted: true });
    rs.spyOn(triggersAPI, "runNow").mockResolvedValue({
      run: {
        id: "run_1",
        trigger_id: "trg_alpha",
        scheduled_slot: "slot-1",
        state: "succeeded",
        summary: "Done",
        started_at: 1800000000,
        finished_at: 1800000005,
      },
    });
    rs.spyOn(triggersAPI, "getNotificationPrefs").mockResolvedValue(DEFAULT_PREFS);
    rs.spyOn(triggersAPI, "patchNotificationPrefs").mockResolvedValue(DEFAULT_PREFS);
    rs.spyOn(triggersAPI, "inboxList").mockResolvedValue(DEFAULT_INBOX);
    rs.spyOn(triggersAPI, "inboxAction").mockResolvedValue({
      item: {
        id: "inbox_1",
        source_kind: "trigger_reminder",
        source_ref_id: "trg_alpha",
        priority: "normal",
        title: "Alpha morning digest",
        summary: "Done",
        evidence: {},
        suggested_action: {},
        state: "done",
        snoozed_until: 0,
        deliver_after: 0,
        occurred_at: 1800000000,
        created_at: 1800000000,
        updated_at: 1800000001,
      },
      unread_count: 0,
    });
    rs.spyOn(triggersAPI, "inboxMarkAllRead").mockResolvedValue({
      marked_read: 0,
      unread_count: 0,
    });
  });

  afterEach(() => {
    cleanup();
    clients.splice(0).forEach((client) => client.clear());
    rs.restoreAllMocks();
    navMocks.push.mockReset();
    navMocks.replace.mockReset();
  });

  it("shows loading skeletons without flashing the empty state while list is pending", () => {
    rs.mocked(triggersAPI.list).mockReturnValue(new Promise(() => undefined));
    renderPage("en-US");

    expect(screen.getByRole("heading", { level: 1, name: "Reminders & Schedules" })).toBeTruthy();
    expect(screen.getAllByRole("status").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByTestId("triggers-empty-state")).toBeNull();
  });

  it("shows the error banner with retry when loading triggers fails without rendering empty state", async () => {
    rs.mocked(triggersAPI.list).mockRejectedValueOnce(new Error("database is locked"));
    renderPage("en-US");

    const banner = await screen.findByRole("alert");
    expect(banner.textContent).toContain("database is locked");
    expect(screen.queryByTestId("triggers-empty-state")).toBeNull();

    rs.mocked(triggersAPI.list).mockResolvedValueOnce(makeListResponse());
    fireEvent.click(within(banner).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(triggersAPI.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("triggers-empty-state")).toBeTruthy();
  });

  it("opens a prefilled create dialog from an empty-state template without calling create", async () => {
    rs.mocked(triggersAPI.list).mockResolvedValue(makeListResponse());
    renderPage("zh-CN");

    const morningBtn = await screen.findByTestId("trigger-template-morning");
    fireEvent.click(morningBtn);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("trigger-form-prompt")).toBeTruthy();
    expect(triggersAPI.create).not.toHaveBeenCalled();
  });

  it("selects timeline rows, loads details, and pauses via the row switch", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const alpha = makeTrigger({
      id: "trg_alpha",
      title: "Alpha morning digest",
      next_fire_at: nowSec + 1800,
    });
    const beta = makeTrigger({
      id: "trg_beta",
      title: "Beta weekly recap",
      prompt: "Summarize this week's commits.",
      next_fire_at: nowSec + 3600,
    });
    rs.mocked(triggersAPI.list).mockResolvedValue(
      makeListResponse({ items: [alpha, beta], active_count: 2 }),
    );
    rs.mocked(triggersAPI.detail).mockImplementation(async (_owner, id) => ({
      trigger: id === beta.id ? beta : alpha,
      runs: [],
    }));

    renderPage("en-US");

    const panel = await screen.findByTestId("trigger-results-panel");
    await waitFor(() =>
      expect(within(panel).getByRole("heading", { level: 2 }).textContent).toBe(
        "Alpha morning digest",
      ),
    );
    expect(triggersAPI.detail).toHaveBeenCalledWith("owner-1", "trg_alpha");

    fireEvent.click(screen.getByTestId("trigger-row-trg_beta"));
    await waitFor(() =>
      expect(within(panel).getByRole("heading", { level: 2 }).textContent).toBe(
        "Beta weekly recap",
      ),
    );
    expect(triggersAPI.detail).toHaveBeenCalledWith("owner-1", "trg_beta");

    fireEvent.click(screen.getByRole("switch", { name: "Alpha morning digest" }));
    await waitFor(() =>
      expect(triggersAPI.patch).toHaveBeenCalledWith("owner-1", "trg_alpha", {
        state: "paused",
        expected_revision: 1,
      }),
    );
  });

  it("shows the quarantine banner and disables creating new reminders during cold restore review", async () => {
    rs.mocked(triggersAPI.list).mockResolvedValue(makeListResponse({ quarantined: true }));
    renderPage("en-US");

    expect(await screen.findByTestId("triggers-quarantine-banner")).toBeTruthy();
    expect(screen.getByTestId("triggers-new-btn").hasAttribute("disabled")).toBe(true);
  });
});
