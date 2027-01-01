"use client";

import { useEffect, useRef, useState } from "react";
import { onConsentNeeded } from "@/lib/api";
import { consentWords } from "@/registry/consent";
import { Button, Dialog, DialogContent } from "@/ui";

/**
 * Asks for permission when a generation uses files that may show or sound like a person. The
 * server decides when: `api()` hears its refusal, opens this window, and sends the same request
 * again on a yes. So every screen that generates has it, without knowing about it.
 */
export function AskConsent() {
  const [open, setOpen] = useState(false);
  const answer = useRef<((yes: boolean) => void) | null>(null);

  function settle(yes: boolean) {
    answer.current?.(yes);
    answer.current = null;
    setOpen(false);
  }

  useEffect(() => {
    const stop = onConsentNeeded(
      () =>
        new Promise<boolean>((resolve) => {
          answer.current?.(false);
          answer.current = resolve;
          setOpen(true);
        }),
    );
    return () => {
      stop();
      answer.current?.(false);
      answer.current = null;
    };
  }, []);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && settle(false)}>
      <DialogContent title={consentWords.title} className="max-w-[420px]">
        <div className="flex flex-col gap-5 p-6 pt-3" data-consent>
          <p className="text-sm leading-5 text-text-secondary">{consentWords.body}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" size="md" onClick={() => settle(false)}>
              Cancel
            </Button>
            <Button variant="white" size="md" onClick={() => settle(true)}>
              {consentWords.confirm}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
