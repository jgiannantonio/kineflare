import type { Metadata } from "next";
import { ForgotPage } from "@/components/entry/forgot-page";
import { AppShell } from "@/components/shell/app-shell";

export const metadata: Metadata = { title: "Lost your password", robots: { index: false }, referrer: "no-referrer" };

export default function ForgotRoute() {
  return (
    <AppShell>
      <ForgotPage />
    </AppShell>
  );
}
