"use client";

import { samples } from "@/content/samples";
import { useSite } from "@/lib/site";
import { cn } from "@/ui";

/**
 * On a server without real generations (mock mode) every result is a ready-made sample. Both
 * parts of saying so live here: put `DemoNote` beside every button that generates, and
 * `SampleMark` on every place that shows a result.
 */
export function DemoNote({ className }: { className?: string }) {
  const { demo } = useSite();
  if (!demo) return null;
  return (
    <p data-demo-note className={cn("text-xs leading-4 text-text-secondary", className)}>
      {samples.before}
    </p>
  );
}

/** Give it the file. `over` floats it on the picture, `short` is for thumbnails. */
export function SampleMark({ file, over, short, className }: { file: { isSample?: boolean } | null | undefined; over?: boolean; short?: boolean; className?: string }) {
  if (!file?.isSample) return null;
  return (
    <span
      data-sample
      title={samples.after}
      className={cn(
        "w-fit max-w-full rounded-sm px-[6px] py-[2px] text-2xs leading-[14px] font-medium",
        over ? "pointer-events-none absolute z-[2] bg-[#000000B3] text-text-primary" : "bg-surface-secondary-strong text-text-muted",
        className,
      )}
    >
      {short ? samples.short : samples.after}
    </span>
  );
}
