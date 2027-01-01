"use client";

import Link from "next/link";
import { useState } from "react";
import { loginCopy } from "@/content/entry";
import { routes } from "@/content/site";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";

/** On every page of a member who has not used the link in the mail yet. */
export function ConfirmBar() {
  const { member } = useSession();
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!member?.pendingEmail || member.email) return null;
  const words = loginCopy.confirm;
  const again = async () => {
    setBusy(true);
    try {
      await api("/api/account/email/resend", { method: "POST" });
      setSaid(words.sent);
    } catch (err) {
      setSaid(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const act = "font-medium text-text-primary underline underline-offset-2 disabled:opacity-50";
  return (
    <section aria-label={words.title} data-confirm-bar className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-border-subtle px-4 py-2 text-center text-sm leading-5 text-text-secondary">
      <span className="min-w-0 break-words">{words.bar(member.pendingEmail)}</span>
      <button type="button" onClick={again} disabled={busy} className={act}>
        {words.again}
      </button>
      <Link href={`${routes.settings}#sign-in`} className={act}>
        {words.change}
      </Link>
      <span role="status">{said}</span>
    </section>
  );
}
