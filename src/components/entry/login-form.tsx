"use client";

import { AtSign, Eye, EyeOff, Gift, Info, LockKeyhole, Ticket } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { LogoMark } from "@/components/brand/logo";
import { loginCopy as c } from "@/content/entry";
import { routes } from "@/content/site";
import { ApiError, api, errorMessage } from "@/lib/api";
import { useQueryParam } from "@/lib/browser";
import { logIn, setSession, signUp, useSession, type Session } from "@/lib/session";
import { useSite } from "@/lib/site";
import { Spinner, cn } from "@/ui";

export type LoginMode = "login" | "join";

/**
 * Only a path on this site: "/x", never "//host" or "https://…". It is read the way a browser reads
 * it, which drops tabs and line breaks, takes "\\" for "/" and resolves "/.", and what was read is
 * what is used.
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || typeof next !== "string") return null;
  if (!next.startsWith("/")) return null;
  const here = "http://this-site.invalid"; // also runs on the server, where there is no `location`
  let url: URL;
  try {
    url = new URL(next, here);
  } catch {
    return null;
  }
  const path = url.pathname + url.search + url.hash;
  return url.origin === here && !path.startsWith("//") ? path : null;
}

/* Sizes from the design: a 48-high row, 12 radius, the faint white fill. */
const row = "flex h-12 w-full items-center rounded-xl text-base leading-5 font-semibold transition-colors duration-150";
const field = cn(row, "gap-[6px] bg-border-subtle px-3 font-medium focus-within:bg-border-default hover:bg-border-default");

/** The two-line heading: "Start making / with ▣ Kineflare". */
export function LoginHeading({ mode, as: Tag = "h2", id }: { mode: LoginMode | "reset" | "forgot" | "confirm"; as?: "h1" | "h2"; id?: string }) {
  return (
    <Tag id={id} className="flex flex-col items-center text-center font-sans text-[32px] leading-9 font-semibold tracking-[-0.0375em] text-text-primary">
      <span>{c[mode].headline}</span>
      <span className="flex items-center gap-2">
        {c.withWord[mode]}
        <span className="flex items-center gap-2 text-brand">
          <LogoMark size={28} />
          {c.brandName}
        </span>
      </span>
    </Tag>
  );
}

/** A password with a button to read it back. `fresh` is for choosing a new one. */
function PasswordField({ value, onChange, label, hint, fresh }: { value: string; onChange: (v: string) => void; label: string; hint: string; fresh: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <label className={field}>
      <LockKeyhole className="size-5 shrink-0 text-text-tab" strokeWidth={1.5} aria-hidden />
      <span className="sr-only">{label}</span>
      <input
        type={show ? "text" : "password"}
        name="password"
        autoComplete={fresh ? "new-password" : "current-password"}
        required
        minLength={fresh ? 10 : undefined}
        maxLength={fresh ? 200 : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={hint}
        className="h-6 min-w-0 flex-1 bg-transparent text-text-primary outline-none placeholder:text-text-tab"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? c.hidePassword : c.showPassword}
        aria-pressed={show}
        className="flex size-5 shrink-0 items-center justify-center rounded-xs text-text-tab transition-colors duration-150 hover:text-text-primary"
      >
        {show ? <EyeOff className="size-4" strokeWidth={1.5} aria-hidden /> : <Eye className="size-4" strokeWidth={1.5} aria-hidden />}
      </button>
    </label>
  );
}

/** Sets a new password with a link from a mail or the operator: /reset?code=… */
export function ResetForm({ code }: { code: string | null }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const words = c.reset;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await setSession(await api<Session>("/api/auth/reset", { method: "POST", body: { code, password } }));
      setDone(true);
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (done || !code) {
    return (
      <div className="flex flex-col items-center gap-4 text-center">
        <p role="status" className="text-sm leading-5 text-text-secondary">{done ? words.done : words.noCode}</p>
        <Link href={routes.login} className={cn(row, "justify-center bg-text-primary text-text-inverse hover:bg-text-soft")}>
          {words.logIn}
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="flex w-full flex-col gap-3">
      <PasswordField value={password} onChange={setPassword} label={words.password} hint={words.password} fresh />
      {problem ? (
        <p role="alert" className="-mt-1 px-1 text-sm leading-4 font-medium text-danger">
          {problem}{" "}
          <Link href={routes.forgot} className="underline underline-offset-2">
            {words.again}
          </Link>
        </p>
      ) : null}
      <button type="submit" disabled={busy} className={cn(row, "justify-center gap-2 bg-text-primary text-text-inverse hover:bg-text-soft disabled:opacity-60")}>
        {busy ? <Spinner label={words.busy} /> : null}
        {busy ? words.busy : words.submit}
      </button>
    </form>
  );
}

const button = cn(row, "justify-center gap-2 bg-text-primary text-text-inverse hover:bg-text-soft disabled:opacity-60");

/** Asks for a link to set a new password. The answer never says whether the address has an account. */
export function ForgotForm() {
  const site = useSite();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const words = c.forgot;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await api("/api/auth/forgot", { method: "POST", body: { email: email.trim() } });
      setDone(true);
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <Link href={routes.login} className={cn(row, "justify-center bg-border-subtle text-text-primary hover:bg-border-default")}>
      {words.back}
    </Link>
  );
  if (!site.ready) return <Spinner className="self-center" />;
  if (!site.mail || done) {
    return (
      <div className="flex flex-col gap-4 text-center">
        <p role="status" className="text-sm leading-5 text-text-secondary">
          {site.mail ? words.done : site.contact ? words.noMail : words.noContact}
          {!site.mail && site.contact ? (
            <>
              {" "}
              <a href={`mailto:${site.contact}`} className="text-text-primary underline underline-offset-2">
                {site.contact}
              </a>
            </>
          ) : null}
        </p>
        {back}
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="flex w-full flex-col gap-3">
      <label className={field}>
        <AtSign className="size-5 shrink-0 text-text-tab" strokeWidth={1.5} aria-hidden />
        <span className="sr-only">{c.email}</span>
        <input
          type="email"
          name="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={c.email}
          className="h-6 min-w-0 flex-1 bg-transparent text-text-primary outline-none placeholder:text-text-tab"
        />
      </label>
      {problem ? (
        <p role="alert" className="-mt-1 px-1 text-sm leading-4 font-medium text-danger">
          {problem}
        </p>
      ) : null}
      <button type="submit" disabled={busy} className={button}>
        {busy ? <Spinner label={words.busy} /> : null}
        {busy ? words.busy : words.submit}
      </button>
      {back}
    </form>
  );
}

/** Behind the link in a mail. A press, not the visit, uses the link: mail programs open links to look at them. */
export function ConfirmForm({ code }: { code: string | null }) {
  const { member } = useSession();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The link itself is used up or too old, so only a new one helps. */
  const [dead, setDead] = useState(false);
  /** Why the password is needed: this browser is not logged in to the account that the link is for. */
  const [asks, setAsks] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const words = c.confirm;

  async function press(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await setSession(await api<Session>("/api/auth/confirm", { method: "POST", body: { code, ...(asks ? { password } : {}) } }));
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === "password_needed") setAsks(err.message);
      else {
        setProblem(errorMessage(err));
        setDead(err instanceof ApiError && err.status === 400);
      }
    } finally {
      setBusy(false);
    }
  }

  if (done || !code) {
    return (
      <div className="flex flex-col gap-4 text-center">
        <p role="status" className="text-sm leading-5 text-text-secondary">{done ? words.done : words.noCode}</p>
        <Link href={member ? routes.home : routes.login} className={button}>
          {member ? words.go : c.login.submit}
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={press} className="flex flex-col gap-3">
      {asks ? (
        <>
          <p role="status" className="px-1 text-center text-sm leading-5 break-words text-text-secondary">
            {asks}
          </p>
          <PasswordField value={password} onChange={setPassword} label={words.password} hint={words.password} fresh={false} />
        </>
      ) : null}
      <button type="submit" disabled={busy} className={button}>
        {busy ? <Spinner label={words.busy} /> : null}
        {busy ? words.busy : words.submit}
      </button>
      {problem ? (
        <p role="alert" className="px-1 text-center text-sm leading-5 font-medium text-danger">
          {problem}
          {dead ? (
            <Link href={routes.forgot} className="mx-auto mt-2 block w-fit underline underline-offset-2">
              {words.lost}
            </Link>
          ) : null}
        </p>
      ) : null}
    </form>
  );
}

/**
 * The email and password form, used by the sign-in window and by /login and /join.
 * `onDone` runs after the server accepted; when `next` is a safe path the form goes there.
 */
export function LoginForm({
  mode,
  onModeChange,
  next,
  onDone,
  autoFocus,
}: {
  mode: LoginMode;
  onModeChange: (m: LoginMode) => void;
  next?: string | null;
  onDone?: () => void;
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const { user } = useSession();
  const guest = !!user?.isGuest;
  const site = useSite();
  const byInvite = site.signup === "invite" && mode === "join";
  // The link `/join?invite=CODE` fills the code in; typing replaces it.
  const linked = useQueryParam("invite");
  const ref = useQueryParam("ref"); // a friend's link
  const [typed, setInvite] = useState<string | null>(null);
  const invite = typed ?? linked ?? "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ids = useId();
  const words = c[mode];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      if (mode === "join") await signUp({ email: email.trim(), password, invite: byInvite ? invite.trim() : undefined, ref: ref ?? undefined });
      else await logIn({ email: email.trim(), password });
      const to = safeNext(next);
      onDone?.();
      if (to) router.push(to);
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex w-full flex-col" aria-describedby={problem ? `${ids}-err` : undefined}>
      <div className="flex flex-col gap-3">
        {byInvite ? (
          <>
            <p data-invite-note className="pb-1 text-center text-sm leading-5 text-text-secondary">{c.inviteOnly}</p>
            <label className={field}>
              <Ticket className="size-5 shrink-0 text-text-tab" strokeWidth={1.5} aria-hidden />
              <span className="sr-only">{c.inviteCode}</span>
              <input
                name="invite"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                placeholder={c.inviteCode}
                className="h-6 min-w-0 flex-1 bg-transparent text-text-primary outline-none placeholder:text-text-tab"
              />
              <span className="size-5 shrink-0" aria-hidden />
            </label>
          </>
        ) : null}
        <label className={field}>
          <AtSign className="size-5 shrink-0 text-text-tab" strokeWidth={1.5} aria-hidden />
          <span className="sr-only">{c.email}</span>
          <input
            type="email"
            name="email"
            autoComplete={mode === "login" ? "username" : "email"}
            autoCapitalize="none"
            spellCheck={false}
            required
            autoFocus={autoFocus}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={c.email}
            className="h-6 min-w-0 flex-1 bg-transparent text-text-primary outline-none placeholder:text-text-tab"
          />
          <span className="size-5 shrink-0" aria-hidden />
        </label>
        <PasswordField value={password} onChange={setPassword} label={c.password} hint={mode === "join" ? c.passwordHintJoin : c.password} fresh={mode === "join"} />

        {problem ? (
          <p id={`${ids}-err`} role="alert" className="-mt-1 px-1 text-sm leading-4 font-medium text-danger">
            {problem}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className={cn(row, "justify-center gap-2 bg-text-primary text-text-inverse shadow-[0_2px_4px_#0000001A] hover:bg-text-soft disabled:opacity-60")}
        >
          {busy ? <Spinner label={words.busy} /> : null}
          {busy ? words.busy : words.submit}
        </button>
      </div>

      <div className="my-5 flex h-4 items-center gap-4" aria-hidden>
        <span className="h-px flex-1 bg-border-subtle" />
        <span className="text-sm leading-4 font-medium text-text-secondary">{c.divider}</span>
        <span className="h-px flex-1 bg-border-subtle" />
      </div>

      <button
        type="button"
        onClick={() => {
          setProblem(null);
          onModeChange(mode === "join" ? "login" : "join");
        }}
        className={cn(row, "justify-center gap-1 bg-border-subtle text-text-primary hover:bg-border-default")}
      >
        <span className="hidden font-medium text-text-secondary sm:inline">{words.switchPrompt}</span>
        {words.switchLabel}
      </button>

      {guest ? (
        <p data-guest-note className="mt-4 flex items-start justify-center gap-2 px-2 text-center text-sm leading-4 font-medium text-brand">
          <Info className="mt-px size-4 shrink-0" strokeWidth={1.5} aria-hidden />
          <span>{mode === "join" ? c.guestKeep : c.guestLose}</span>
        </p>
      ) : mode === "join" ? (
        <p className="flex h-12 items-center justify-center gap-2 text-sm leading-4 font-medium text-brand">
          <Gift className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
          {c.joinPerk}
        </p>
      ) : null}

      {mode === "login" && site.mail ? (
        <Link href={routes.forgot} className="mt-4 self-center text-sm leading-5 text-text-primary underline underline-offset-2">
          {c.lostLink}
        </Link>
      ) : mode === "login" && site.contact ? (
        <p className="mt-4 text-center text-sm leading-5 text-text-secondary">
          {c.lost}{" "}
          <a href={`mailto:${site.contact}`} className="text-text-primary underline underline-offset-2">
            {site.contact}
          </a>
        </p>
      ) : null}
    </form>
  );
}

export function SmallPrint({ className }: { className?: string }) {
  const w = c.smallPrint;
  // In a new tab, so that nothing typed in the form is lost.
  const link = (href: string, words: string) => (
    <a href={href} target="_blank" className="text-text-primary underline underline-offset-2">
      {words}
    </a>
  );
  return (
    <p className={cn("text-center text-xs leading-4 text-text-secondary", className)}>
      {w.before} {link(routes.terms, w.terms)} {w.between} {link(routes.privacy, w.privacy)}
      {w.after}
    </p>
  );
}
