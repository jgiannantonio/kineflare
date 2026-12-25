import type { Metadata } from "next";
import { connection } from "next/server";
import { LegalDocument } from "@/components/legal/legal-document";
import { AppShell } from "@/components/shell/app-shell";
import { termsPage } from "@/content/legal";
import { legalFacts } from "@/server/config";

export const metadata: Metadata = { title: "Terms", description: "The rules for using this site." };

/** Not prerendered: a page of law should arrive whole, also where scripts are off. */
export const instant = false;

export default async function Terms() {
  await connection(); // the words follow this server's settings, which are not known at build time
  return (
    <AppShell nav="full" footer>
      <LegalDocument page={termsPage(legalFacts())} />
    </AppShell>
  );
}
