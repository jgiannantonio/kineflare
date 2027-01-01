import "server-only";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { brand } from "@/config/brand";
import { contactEmail, mailSettings } from "./config";
import { configuredOrigin } from "./origin";

/**
 * Mail about the account itself, through Resend's HTTP API. Nothing else is ever sent.
 *
 * Every mail goes out after the answer has been given. So the answer is never slower when there
 * is somebody to write to, and nobody can tell from the clock which addresses have an account.
 */

interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Runs `work` once the response has been sent. What goes wrong is logged, without addresses. */
export function afterAnswer(work: () => Promise<void> | void) {
  after(async () => {
    try {
      await work();
    } catch (err) {
      console.error("[mail]", err instanceof Error ? err.message : err);
    }
  });
}

const PAUSES = [1_000, 5_000];

export async function sendMail(mail: Mail) {
  const settings = mailSettings();
  if (!settings) return;
  const key = randomUUID(); // The same for each try, so a mail whose answer got lost is not sent twice.
  for (let i = 0; ; i++) {
    let problem: string;
    let final = false;
    try {
      const res = await fetch(settings.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${settings.key}`, "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify({ from: settings.from, to: [mail.to], subject: mail.subject, text: mail.text }),
        signal: AbortSignal.timeout(10_000),
        redirect: "error",
      });
      await res.body?.cancel();
      if (res.ok) return;
      problem = `the mail service answered ${res.status}`;
      final = res.status < 500 && res.status !== 429;
    } catch (err) {
      problem = `the mail service did not answer (${err instanceof Error ? err.name : "unknown"})`;
    }
    if (final || i >= PAUSES.length) throw new Error(`"${mail.subject}" was not sent: ${problem}.`);
    await new Promise((r) => setTimeout(r, PAUSES[i]));
  }
}

/* ---------------------------------- words --------------------------------- */

const link = (path: string) => `${configuredOrigin()}${path}`;

function letter(...parts: string[]): string {
  const to = contactEmail();
  return [...parts, `${brand.name}\n${link("/")}${to ? `\nQuestions: ${to}` : ""}`].join("\n\n");
}

export const mails = {
  confirm: (to: string, code: string, handle: string): Mail => ({
    to,
    subject: `Confirm your email for ${brand.name}`,
    text: letter(
      `The ${brand.name} account @${handle} was made with this address, or wants to use it. If that account is yours, open this link to confirm:`,
      link(`/confirm?code=${code}`),
      `It works once, for 24 hours, together with the password of that account. If the account is not yours, do nothing: your address will not be used.`,
    ),
  }),
  alreadyMember: (to: string): Mail => ({
    to,
    subject: `You already have a ${brand.name} account`,
    text: letter(
      `Someone, perhaps you, just tried to use this address for a ${brand.name} account. It already has one, and nothing about it has changed.`,
      `Log in: ${link("/login")}\nLost your password: ${link("/forgot")}`,
      `If this was not you, you can ignore this mail.`,
    ),
  }),
  reset: (to: string, code: string, handle: string): Mail => ({
    to,
    subject: `Set a new ${brand.name} password`,
    text: letter(`Open this link to set a new password for the account @${handle}:`, link(`/reset?code=${code}`), `It works once, for one hour, and also ends every session, API key and webhook of the account. If you did not ask for this, do nothing: your password stays as it is.`),
  }),
  passwordChanged: (to: string): Mail => ({
    to,
    subject: `Your ${brand.name} password was changed`,
    text: letter(`The password of your account was just changed, and every other device was signed out.`, `If this was not you, set a new password now: ${link("/forgot")}`),
  }),
  emailChanging: (to: string, next: string): Mail => ({
    to,
    subject: `A new email address for your ${brand.name} account`,
    text: letter(
      `Someone who is logged in to your account asked to change its address to ${next}. This address stays in use until the link we sent there is opened.`,
      `If this was not you, set a new password now: ${link("/forgot")}`,
    ),
  }),
  emailChanged: (to: string, next: string): Mail => ({
    to,
    subject: `Your ${brand.name} email address was changed`,
    text: letter(`Your account now uses ${next}. This address no longer works for logging in.`, `If this was not you, write to us at once.`),
  }),
};
