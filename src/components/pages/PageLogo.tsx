import { cn } from "@/lib/utils";

interface PageLogoProps {
  src?: string | null;
  name: string;
  size?: number;
  className?: string;
  /** Square logos read as organisations; round ones read as people. */
  rounded?: boolean;
}

/**
 * A page's picture.
 *
 * A page is an organisation, so its picture is a square logo rather than a
 * round portrait. When no logo has been uploaded the name's own initials
 * stand in, in CONNEXA's colours — never somebody else's artwork.
 */
export function PageLogo({ src, name, size = 64, className, rounded = false }: PageLogoProps) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  const shape = rounded ? "rounded-full" : "rounded-xl";

  if (!src) {
    return (
      <span
        className={cn(
          "inline-flex items-center justify-center font-bold text-white select-none",
          shape,
          className
        )}
        style={{
          width: size,
          height: size,
          fontSize: Math.max(11, Math.round(size * 0.34)),
          background: "linear-gradient(135deg, #12372A 0%, #1c5c46 100%)",
        }}
        aria-hidden="true"
      >
        {initials || "P"}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
      className={cn("object-cover bg-[var(--bg-soft)]", shape, className)}
      style={{ width: size, height: size }}
    />
  );
}
