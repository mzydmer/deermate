"use client";

import {
  BotIcon,
  BellIcon,
  CableIcon,
  CpuIcon,
  InfoIcon,
  BrainIcon,
  PaletteIcon,
  ShieldCheckIcon,
  UserCogIcon,
  UsersRoundIcon,
  UserIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";

import { BrandMarkImage } from "@/components/deermate/brand";
import { dmCopy } from "@/components/deermate/i18n/copy";
import { ModelSettingsOnboardingBanner } from "@/components/deermate/patterns/onboarding-surfaces";
import { SettingsModalFrame } from "@/components/deermate/patterns/settings-surfaces";
import { Skeleton, Text } from "@/components/deermate/ui";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAuth } from "@/core/auth/AuthProvider";
import { useI18n } from "@/core/i18n/hooks";
import { useModels } from "@/core/models/hooks";

function SettingsPageLoading() {
  return <Skeleton label="Loading settings" />;
}

const AccountSettingsPage = dynamic(
  () =>
    import("./account-settings-page").then(
      (module) => module.AccountSettingsPage,
    ),
  { loading: SettingsPageLoading },
);
const AppearanceSettingsPage = dynamic(
  () =>
    import("./appearance-settings-page").then(
      (module) => module.AppearanceSettingsPage,
    ),
  { loading: SettingsPageLoading },
);
const ChannelsSettingsPage = dynamic(
  () =>
    import("./channels-settings-page").then(
      (module) => module.ChannelsSettingsPage,
    ),
  { loading: SettingsPageLoading },
);
const MemorySettingsPage = dynamic(
  () =>
    import("./memory-settings-page").then(
      (module) => module.MemorySettingsPage,
    ),
  { loading: SettingsPageLoading },
);
const NotificationSettingsPage = dynamic(
  () =>
    import("./notification-settings-page").then(
      (module) => module.NotificationSettingsPage,
    ),
  { loading: SettingsPageLoading },
);
const SubagentSettingsPage = dynamic(
  () =>
    import("./subagent-settings-page").then(
      (module) => module.SubagentSettingsPage,
    ),
  { loading: SettingsPageLoading },
);
const ModelSettingsPage = dynamic(
  () =>
    import("./model-settings-page").then((module) => module.ModelSettingsPage),
  { loading: SettingsPageLoading },
);
const UserSettingsPage = dynamic(
  () =>
    import("./user-settings-page").then((module) => module.UserSettingsPage),
  { loading: SettingsPageLoading },
);
const AboutSettingsPage = dynamic(
  () =>
    import("./about-settings-page").then((module) => module.AboutSettingsPage),
  { loading: SettingsPageLoading },
);
const ExecutionAgentsPage = dynamic(
  () =>
    import("@/components/deermate/agents/execution-agents-page").then(
      (module) => module.ExecutionAgentsPage,
    ),
  { loading: SettingsPageLoading },
);
const OutboundRulesPage = dynamic(
  () =>
    import("@/components/deermate/policy/outbound-rules-page").then(
      (module) => module.OutboundRulesPage,
    ),
  { loading: SettingsPageLoading },
);

export type SettingsSection =
  | "models"
  | "users"
  | "agents"
  | "policy"
  | "account"
  | "appearance"
  | "channels"
  | "memory"
  | "subagents"
  | "notification"
  | "about";

type SettingsDialogProps = React.ComponentProps<typeof Dialog> & {
  defaultSection?: SettingsSection;
};

export function SettingsDialog(props: SettingsDialogProps) {
  const { defaultSection = "appearance", ...dialogProps } = props;
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const { user } = useAuth();
  const isAdmin = user?.system_role === "admin";
  const navigationRef = useRef<HTMLElement>(null);
  const [activeSection, setActiveSection] =
    useState<SettingsSection>(defaultSection);

  useEffect(() => {
    // When opening the dialog, ensure the active section follows the caller's intent.
    // This allows triggers like "About" to open the dialog directly on that page.
    if (dialogProps.open) {
      setActiveSection(defaultSection);
    }
  }, [defaultSection, dialogProps.open]);

  const sections = useMemo(() => {
    const items: {
      id: SettingsSection;
      label: string;
      icon: typeof BotIcon;
    }[] = [
      { id: "models", label: t.settings.sections.models, icon: BotIcon },
      {
        id: "account",
        label: t.settings.sections.account,
        icon: UserIcon,
      },
      {
        id: "appearance",
        label: t.settings.sections.appearance,
        icon: PaletteIcon,
      },
      {
        id: "notification",
        label: t.settings.sections.notification,
        icon: BellIcon,
      },
      {
        id: "channels",
        label: t.settings.sections.channels,
        icon: CableIcon,
      },
      {
        id: "memory",
        label: t.settings.sections.memory,
        icon: BrainIcon,
      },
      {
        id: "subagents",
        label: t.settings.sections.subagents,
        icon: UsersRoundIcon,
      },
      { id: "about", label: t.settings.sections.about, icon: InfoIcon },
    ];
    // User management, execution agents, and outbound policy rules are
    // admin-only, matching Go control-plane RBAC.
    if (isAdmin) {
      items.splice(
        1,
        0,
        {
          id: "users",
          label: t.settings.sections.users,
          icon: UserCogIcon,
        },
        {
          id: "agents",
          label: dmCopy(zh, "settings.sections.agents"),
          icon: CpuIcon,
        },
        {
          id: "policy",
          label: dmCopy(zh, "settings.sections.policy"),
          icon: ShieldCheckIcon,
        },
      );
    }
    return items;
  }, [
    isAdmin,
    zh,
    t.settings.sections.models,
    t.settings.sections.users,
    t.settings.sections.account,
    t.settings.sections.appearance,
    t.settings.sections.channels,
    t.settings.sections.memory,
    t.settings.sections.subagents,
    t.settings.sections.notification,
    t.settings.sections.about,
  ]);

  const activeEntry =
    sections.find((section) => section.id === activeSection) ?? sections[0]!;
  const activeId = activeEntry.id;
  const modelsQuery = useModels({
    enabled: Boolean(dialogProps.open && isAdmin && activeId === "models"),
  });
  const showModelsOnboarding =
    isAdmin &&
    activeId === "models" &&
    !modelsQuery.isLoading &&
    !modelsQuery.error &&
    modelsQuery.models.length === 0;

  useEffect(() => {
    if (!dialogProps.open) return;
    const frame = requestAnimationFrame(() => {
      navigationRef.current
        ?.querySelector('[aria-current="page"]')
        ?.scrollIntoView({
          block: "nearest",
          inline: "nearest",
        });
    });
    return () => cancelAnimationFrame(frame);
  }, [dialogProps.open, activeId]);

  return (
    <Dialog
      {...dialogProps}
      onOpenChange={(open) => props.onOpenChange?.(open)}
    >
      <DialogContent
        className="dm-settings-dialog flex h-[78vh] max-h-[calc(100vh-2rem)] flex-col sm:max-w-4xl md:max-w-5xl"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          const activeBtn =
            navigationRef.current?.querySelector<HTMLElement>(
              '[aria-current="page"]',
            );
          if (activeBtn) {
            event.preventDefault();
            activeBtn.focus();
          }
        }}
      >
        <SettingsModalFrame
          header={
            <DialogHeader className="gap-0.5 text-left">
              <div className="flex items-center gap-2">
                <BrandMarkImage size={24} />
                <DialogTitle>{t.settings.title}</DialogTitle>
              </div>
              <Text as="p" size="caption" tone="muted">
                {dmCopy(zh, "settings.rail.subtitle")}
              </Text>
            </DialogHeader>
          }
          navRef={navigationRef}
          navItems={sections.map(({ id, label, icon }) => ({
            id,
            label,
            icon,
            active: activeId === id,
            onSelect: () => setActiveSection(id),
          }))}
          userEmail={user?.email}
          isAdmin={isAdmin}
          zh={zh}
          activeTitle={activeEntry.label}
          activeIcon={activeEntry.icon}
          content={
            <ScrollArea
              data-testid="settings-content"
              className="h-full min-h-0 min-w-0 flex-1"
            >
              <div className="max-w-[700px] space-y-8 p-4 min-[600px]:p-6">
                {activeId === "models" && (
                  <>
                    {showModelsOnboarding && (
                      <ModelSettingsOnboardingBanner zh={zh} />
                    )}
                    <ModelSettingsPage />
                  </>
                )}
                {activeId === "users" && <UserSettingsPage />}
                {activeId === "agents" && <ExecutionAgentsPage />}
                {activeId === "policy" && <OutboundRulesPage />}
                {activeId === "account" && <AccountSettingsPage />}
                {activeId === "appearance" && <AppearanceSettingsPage />}
                {activeId === "memory" && <MemorySettingsPage />}
                {activeId === "subagents" && <SubagentSettingsPage />}
                {activeId === "notification" && <NotificationSettingsPage />}
                {activeId === "channels" && <ChannelsSettingsPage />}
                {activeId === "about" && <AboutSettingsPage />}
              </div>
            </ScrollArea>
          }
        />
      </DialogContent>
    </Dialog>
  );
}
