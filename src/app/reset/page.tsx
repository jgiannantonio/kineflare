import type { Metadata } from "next";
import { ResetPage } from "@/components/entry/reset-page";
import { AppShell } from "@/components/shell/app-shell";

export const metadata: Metadata = { title: "Set a new password", robots: { index: false }, referrer: "no-referrer" };

export default function ResetRoute() {
  return (
    <AppShell>
      <ResetPage />
    </AppShell>
  );
}
