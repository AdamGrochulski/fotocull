import type { ReactNode } from "react";

/**
 * fotocull's own line icons: a 24-unit grid, drawn with the text colour, so
 * they follow the button they sit in (accent, keep, muted). They replace the
 * emoji and font symbols that looked different on every system.
 */
export type IconName =
  | "photo"
  | "video"
  | "settings"
  | "grid"
  | "compare"
  | "stack"
  | "focus"
  | "reset"
  | "check"
  | "close"
  | "up"
  | "down"
  | "left"
  | "right"
  | "more"
  | "folder"
  | "card"
  | "shadows"
  | "highlights"
  | "external";

const shapes: Record<IconName, ReactNode> = {
  external: (
    <>
      <path d="M13.5 4.5h6v6M19.5 4.5l-8.5 8.5" />
      <path d="M17.5 14v4a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4" />
    </>
  ),
  photo: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="M3.5 17l5-4.5 3.5 3 3-2.5 5.5 4.5" />
    </>
  ),
  video: (
    <>
      <rect x="2.5" y="6" width="13.5" height="12" rx="2.5" />
      <path d="M16 10.5l5.5-3v9l-5.5-3" />
    </>
  ),
  settings: (
    <>
      <path d="M9.84 4.92L10.17 2.58L13.83 2.58L14.16 4.92A7.4 7.4 0 0 1 15.47 5.47L17.37 4.04L19.96 6.63L18.53 8.53A7.4 7.4 0 0 1 19.08 9.84L21.42 10.17L21.42 13.83L19.08 14.16A7.4 7.4 0 0 1 18.53 15.47L19.96 17.37L17.37 19.96L15.47 18.53A7.4 7.4 0 0 1 14.16 19.08L13.83 21.42L10.17 21.42L9.84 19.08A7.4 7.4 0 0 1 8.53 18.53L6.63 19.96L4.04 17.37L5.47 15.47A7.4 7.4 0 0 1 4.92 14.16L2.58 13.83L2.58 10.17L4.92 9.84A7.4 7.4 0 0 1 5.47 8.53L4.04 6.63L6.63 4.04L8.53 5.47A7.4 7.4 0 0 1 9.84 4.92Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </>
  ),
  compare: (
    <>
      <rect x="3" y="5" width="8" height="14" rx="1.5" />
      <rect x="13" y="5" width="8" height="14" rx="1.5" />
    </>
  ),
  stack: (
    <>
      <rect x="8" y="3.5" width="12.5" height="12.5" rx="2" />
      <path d="M5 7.5v10a3 3 0 0 0 3 3h9.5" />
    </>
  ),
  focus: (
    <>
      <path d="M4 9V6.5A2.5 2.5 0 0 1 6.5 4H9M15 4h2.5A2.5 2.5 0 0 1 20 6.5V9M20 15v2.5a2.5 2.5 0 0 1-2.5 2.5H15M9 20H6.5A2.5 2.5 0 0 1 4 17.5V15" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  reset: (
    <>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9" />
      <path d="M4.5 4.5V9H9" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  left: <path d="M19 12H5M11 6l-6 6 6 6" />,
  right: <path d="M5 12h14M13 6l6 6-6 6" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3} />,
  folder: <path d="M3.5 17.5v-11A1.5 1.5 0 0 1 5 5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" />,
  card: (
    <>
      <path d="M6 20.5h12a1.5 1.5 0 0 0 1.5-1.5V5A1.5 1.5 0 0 0 18 3.5H9.5L4.5 8.5V19A1.5 1.5 0 0 0 6 20.5z" />
      <path d="M10 7.5v2.5M13 7.5v2.5M16 7.5v2.5" />
    </>
  ),
  shadows: <path d="M15.5 6l-8 6 8 6z" fill="currentColor" />,
  highlights: <path d="M8.5 6l8 6-8 6z" fill="currentColor" />,
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      className={className ? `fc-icon ${className}` : "fc-icon"}
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      {shapes[name]}
    </svg>
  );
}
