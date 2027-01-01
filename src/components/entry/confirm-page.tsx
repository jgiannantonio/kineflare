"use client";

import { useQueryParam } from "@/lib/browser";
import { ConfirmForm, LoginHeading } from "./login-form";

/** /confirm?code=…: the page behind the link that proves an address. */
export function ConfirmPage() {
  const code = useQueryParam("code");
  return (
    <div className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center">
      <section aria-labelledby="entry-heading" className="flex w-full max-w-[464px] flex-col rounded-4xl bg-surface-glass px-5 py-16 backdrop-blur-[40px] sm:px-16 sm:py-[72px]">
        <LoginHeading mode="confirm" as="h1" id="entry-heading" />
        <div className="mt-8 flex flex-col">
          <ConfirmForm code={code} />
        </div>
      </section>
    </div>
  );
}
