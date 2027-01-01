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

const tag = "w-fit max-w-full shrink-0 rounded-sm px-[6px] py-[2px] text-2xs leading-[14px] font-medium";
const floating = "pointer-events-none absolute z-[2] bg-[#000000B3] text-text-primary";
const inline = "bg-surface-secondary-strong text-text-muted";

/** On everything shown in public. Only generated files can be posted, so all of it is made with AI. */
export function PostMark({ post, over, className }: { post: { isSample: boolean; author: { isSample: boolean } }; over?: boolean; className?: string }) {
  const long = post.author.isSample ? samples.seeded : post.isSample ? samples.after : samples.ai;
  return (
    <span data-post-mark title={long} className={cn(tag, over ? floating : inline, className)}>
      {over ? (long === samples.ai ? samples.aiShort : samples.short) : long}
    </span>
  );
}

/** Beside the name of a person the demo seed made up. */
export function PersonMark({ who, long, className }: { who: { isSample: boolean }; long?: boolean; className?: string }) {
  if (!who.isSample) return null;
  return (
    <span data-person-mark title={samples.person} className={cn(tag, inline, className)}>
      {long ? samples.person : samples.short}
    </span>
  );
}

/** Give it the file. `over` floats it on the picture, `short` is for thumbnails. */
export function SampleMark({ file, over, short, className }: { file: { isSample?: boolean } | null | undefined; over?: boolean; short?: boolean; className?: string }) {
  if (!file?.isSample) return null;
  return (
    <span
      data-sample
      title={samples.after}
      className={cn(tag, over ? floating : inline, className)}
    >
      {short ? samples.short : samples.after}
    </span>
  );
}
