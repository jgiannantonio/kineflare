import { brand } from "@/config/brand";
import { cn } from "@/ui";

/**
 * The Kineflare mark: a dark K on a lime tile, its lower leg trailing like a motion smear, with a
 * magenta four-point flare catching the tip of the upper arm. It is our own drawing; the same art
 * ships as public/brand/kineflare-mark.svg and the app icons. `size` is the tile's side in pixels.
 */
export function LogoMark({ size = 20, className, title }: { size?: number; className?: string; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={cn("shrink-0", className)}
    >
      <rect width="64" height="64" rx="16" fill="#D1FE17" />
      <rect x="13" y="13" width="11" height="38" rx="2.5" fill="#0F1113" />
      <path d="M28 39 40 51h12.5L34 32.5z" fill="#0F1113" fillOpacity="0.42" />
      <path d="M24 31 40.5 13h12L24 44z" fill="#0F1113" />
      <path d="M48 4.5C49.68 13.32 49.68 13.32 58.5 15C49.68 16.68 49.68 16.68 48 25.5C46.32 16.68 46.32 16.68 37.5 15C46.32 13.32 46.32 13.32 48 4.5Z" fill="#FF005B" />
    </svg>
  );
}

/** The mark with the name beside it, for footers and dialogs. */
export function Logo({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark size={size} />
      <span className="font-display text-base leading-5 font-bold tracking-[-0.01em] text-text-primary">{brand.name}</span>
    </span>
  );
}

/** A model maker's badge: the first letter of the maker's name. We ship no third-party logos. */
export function VendorGlyph({ vendor, className }: { vendor: string; className?: string }) {
  return (
    <span aria-hidden className={cn("font-display text-xs leading-4 font-bold text-text-primary uppercase", className)}>
      {vendor.trim().charAt(0) || "·"}
    </span>
  );
}
