import { type Metadata } from "next";
import { cookies, headers } from "next/headers";

import { LandingPage } from "@/components/deermate/patterns/landing-page";
import { getServerSideUser } from "@/core/auth/server";
import { normalizeLocale, type Locale } from "@/core/i18n/locale";
import { isStaticWebsiteOnly } from "@/core/static-mode";

export const metadata: Metadata = {
  title: "DeerMate · 你的私人 AI，统筹你的 Agent 与设备",
  description:
    "对话与长期记忆始终在线，按边界调度你机器上的专职 Agent 与工具，结果独立可验。",
};

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const headerStore = await headers();
  const rawLocale = cookieStore.get("locale")?.value;
  let initialLocale: Locale;

  if (rawLocale) {
    let decoded = rawLocale;
    try {
      decoded = decodeURIComponent(rawLocale);
    } catch {
      /* Keep raw cookie value when decoding fails. */
    }
    initialLocale = normalizeLocale(decoded);
  } else {
    const acceptLang = (headerStore.get("accept-language") ?? "").toLowerCase();
    initialLocale = acceptLang.startsWith("en") ? "en-US" : "zh-CN";
  }

  let initialAuthenticated = false;
  if (isStaticWebsiteOnly()) {
    initialAuthenticated = true;
  } else if (cookieStore.has("access_token")) {
    const authResult = await getServerSideUser();
    initialAuthenticated = authResult.tag === "authenticated";
  }

  return (
    <LandingPage
      initialLocale={initialLocale}
      initialAuthenticated={initialAuthenticated}
    />
  );
}
