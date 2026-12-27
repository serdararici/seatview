// Simple line drawings for the upcoming venue kinds. Decorative: the label
// next to each drawing carries the meaning, so they are hidden from screen readers.

import type { UpcomingKind } from "./venues";

const common = {
  viewBox: "0 0 96 64",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  focusable: false,
};

export default function Drawing({ kind, className }: { kind: UpcomingKind; className?: string }) {
  switch (kind) {
    case "concert-hall":
      // Stage at the top, stalls as curved rows, a balcony arc behind.
      return (
        <svg {...common} className={className}>
          <rect x="30" y="6" width="36" height="8" rx="1" />
          <path d="M22 28c8-5 44-5 52 0M18 37c10-6 50-6 60 0M14 46c12-7 56-7 68 0" />
          <path d="M8 58c14-9 66-9 80 0" strokeDasharray="3 4" />
        </svg>
      );
    case "cinema":
      // Wide screen and straight rows of seats.
      return (
        <svg {...common} className={className}>
          <path d="M14 8h68l-4 8H18z" />
          {[30, 39, 48, 57].map((y) => (
            <path key={y} d={`M${20 - (y - 30) / 3} ${y}h${56 + (2 * (y - 30)) / 3}`} strokeDasharray="5 3" />
          ))}
        </svg>
      );
    case "train":
      // Carriage side with a row of windows and wheels.
      return (
        <svg {...common} className={className}>
          <rect x="6" y="14" width="84" height="32" rx="6" />
          {[14, 30, 46, 62].map((x) => (
            <rect key={x} x={x} y="21" width="12" height="10" rx="1.5" />
          ))}
          <circle cx="24" cy="52" r="5" />
          <circle cx="72" cy="52" r="5" />
          <path d="M2 58h92" />
        </svg>
      );
    case "bus":
      // Bus side: windscreen, side windows, door and two wheels.
      return (
        <svg {...common} className={className}>
          <path d="M8 46V18c0-3 2-5 5-5h66c4 0 7 3 8 7l3 12v14z" />
          {[14, 30, 46].map((x) => (
            <rect key={x} x={x} y="19" width="12" height="10" rx="1.5" />
          ))}
          <path d="M64 19h14l4 12H64z" />
          <circle cx="26" cy="50" r="5" />
          <circle cx="70" cy="50" r="5" />
        </svg>
      );
  }
}
