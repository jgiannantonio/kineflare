"use client";

import { Clapperboard, Cpu, Film, Layers, Plug, Sparkles } from "lucide-react";
import Link from "next/link";
import { featureTiles, type FeatureTile } from "@/content/home";
import { copy } from "@/content/super";
import { useSite } from "@/lib/site";
import { cn } from "@/ui";

const ICONS: Record<FeatureTile["icon"], typeof Film> = {
  remix: Layers,
  video: Film,
  supercomputer: Cpu,
  cinema: Clapperboard,
  mcp: Plug,
  horizon: Sparkles,
};

function FeatureCard({ tile }: { tile: FeatureTile }) {
  const Icon = ICONS[tile.icon];
  return (
    <Link
      href={tile.href}
      className="group flex h-[130px] items-center justify-center rounded-2xl border border-border-subtle p-[2px] transition-colors duration-150 hover:border-border-default"
    >
      <span className="flex size-full flex-col justify-between overflow-hidden rounded-xl bg-surface-secondary-strong px-[14px] py-[14px] transition-colors duration-150 group-hover:bg-surface-tertiary">
        <span className="flex items-start justify-between gap-2">
          <Icon className="size-5 shrink-0 text-text-primary" strokeWidth={1.5} aria-hidden />
          {tile.tag && (
            <span
              className={cn(
                "flex h-[18px] shrink-0 items-center rounded-xs px-[7px] font-display text-xs leading-[18px] font-bold uppercase",
                tile.tag.tone === "brand" ? "bg-brand text-ink" : "bg-[#5E6369] text-text-primary",
              )}
            >
              {tile.tag.label}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-[3px]">
          <span className="truncate text-sm leading-6 font-semibold text-text-primary">{tile.title}</span>
          <span className="line-clamp-2 text-xs leading-[18px] text-text-muted">{tile.sub}</span>
        </span>
      </span>
    </Link>
  );
}

/** The six studio tiles under the carousel. Supercomputer is marked where it is a scripted stand-in. */
export function StudioTiles() {
  const { superDemo } = useSite();
  return (
    <nav aria-label="Studios" className="grid w-full grid-cols-2 gap-3 sm:grid-cols-3 min-[1200px]:grid-cols-6">
      {featureTiles.map((t) => (
        <FeatureCard key={t.id} tile={superDemo && t.id === "supercomputer" ? { ...t, tag: { label: copy.demo, tone: "neutral" } } : t} />
      ))}
    </nav>
  );
}
