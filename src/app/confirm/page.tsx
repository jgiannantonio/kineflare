import type { Metadata } from "next";
import { ConfirmPage } from "@/components/entry/confirm-page";
import { AppShell } from "@/components/shell/app-shell";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false }, referrer: "no-referrer" };

export default function ConfirmRoute() {
  return (
    <AppShell>
      <ConfirmPage />
    </AppShell>
  );
}
