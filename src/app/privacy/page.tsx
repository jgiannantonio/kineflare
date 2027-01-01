import type { Metadata } from "next";
import { connection } from "next/server";
import { LegalDocument } from "@/components/legal/legal-document";
import { AppShell } from "@/components/shell/app-shell";
import { privacyPage } from "@/content/legal";
import { legalFacts } from "@/server/config";

export const metadata: Metadata = { title: "Privacy", description: "What this site keeps about you, where it goes, and how to remove it." };

/** Not prerendered: a page of law should arrive whole, also where scripts are off. */
export const instant = false;

export default async function Privacy() {
  await connection(); // the words follow this server's settings, which are not known at build time
  return (
    <AppShell nav="full" footer>
      <LegalDocument page={privacyPage(legalFacts())} />
    </AppShell>
  );
}
