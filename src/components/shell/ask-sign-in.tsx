"use client";

import { useEffect, useState } from "react";
import { LoginDialog } from "@/components/entry/login-dialog";
import { ASK_SIGN_IN } from "@/lib/session";

/** Opens the sign-in window when a page needs an account and this server has no guests. */
export function AskSignIn() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(ASK_SIGN_IN, show);
    return () => window.removeEventListener(ASK_SIGN_IN, show);
  }, []);
  return <LoginDialog open={open} onOpenChange={setOpen} mode="join" />;
}
