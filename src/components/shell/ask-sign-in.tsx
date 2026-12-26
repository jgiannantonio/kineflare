"use client";

import { useEffect, useState } from "react";
import { LoginDialog } from "@/components/entry/login-dialog";
import { loginCopy } from "@/content/entry";
import { SIGNED_OUT } from "@/lib/api";
import { ASK_SIGN_IN, leaveEnded, useSession } from "@/lib/session";

/**
 * Opens the sign-in window when a page needs an account and this server has no guests, and when
 * somebody's session has ended. In the second case the page behind it stays as it was, with
 * whatever was typed on it, until they log in again or close the window.
 */
export function AskSignIn() {
  const { member } = useSession();
  const [open, setOpen] = useState<"join" | "ended" | null>(null);
  const signedIn = member !== null;
  useEffect(() => {
    const show = () => setOpen("join");
    const ended = () => signedIn && setOpen("ended");
    window.addEventListener(ASK_SIGN_IN, show);
    window.addEventListener(SIGNED_OUT, ended);
    return () => {
      window.removeEventListener(ASK_SIGN_IN, show);
      window.removeEventListener(SIGNED_OUT, ended);
    };
  }, [signedIn]);
  return (
    <LoginDialog
      open={open !== null}
      onOpenChange={(o) => {
        if (o) return;
        if (open === "ended") void leaveEnded().catch(() => {});
        setOpen(null);
      }}
      mode={open === "ended" ? "login" : "join"}
      notice={open === "ended" ? loginCopy.ended : undefined}
    />
  );
}
