// Line drawings for the "Yakında" row, all in one style and all seen from the
// seat: the view in thin lines, and in a heavier line at the bottom what is
// right in front of you. Decorative; the label next to them says the same.

import type { ReactNode } from "react";
import type { UpcomingKind } from "./upcoming";

interface Drawing {
  view: ReactNode;
  near: ReactNode;
}

const DRAWINGS: Record<UpcomingKind, Drawing> = {
  // Stage opening with curtains and a grand piano; the balcony rail below.
  "concert-hall": {
    view: (
      <>
        <path d="M22 50V22C22 11 40 6 60 6s38 5 38 16v28" />
        <path d="M31 46c5-8 6-20 5-35M89 46c-5-8-6-20-5-35M22 46h76" />
        <path d="M49 46v-9M71 46v-9M46 37h28v-4c-6 0-8-5-14-5-8 0-14 2-14 9zM48 31l22-13 4 15" />
      </>
    ),
    near: <path d="M3 57c34 6 80 6 114 0M3 57v18M117 57v18M22 60v15M41 61.200v14M60 61.500v14M79 61.200v14M98 60v15" />,
  },
  // Wide screen with the light of the projector; seat backs below.
  cinema: {
    view: (
      <>
        <path d="M12 8c32 4 64 4 96 0v36c-32-4-64-4-96 0z" />
        <path d="M12 38c14-3 20-14 30-14s12 8 20 8 14-12 24-12 14 8 22 10" />
        <circle cx="34" cy="18" r="3.5" />
      </>
    ),
    near: <path d="M4 76V63c0-4 2-6 6-6h18c4 0 6 2 6 6v13M43 76V63c0-4 2-6 6-6h22c4 0 6 2 6 6v13M86 76V63c0-4 2-6 6-6h18c4 0 6 2 6 6v13" />,
  },
  // Pitch in perspective with the far stand; heads of the row in front below.
  stadium: {
    view: (
      <>
        <path d="M4 20c36-9 76-9 112 0M10 11c32-7 68-7 100 0" />
        <path d="M27 25h66l17 28H10zM60 25v28" />
        <ellipse cx="60" cy="37" rx="12" ry="5" />
        <path d="M24.5 29h9l-4 12H17.300M95.5 29h-9l4 12h12.2" />
      </>
    ),
    near: <path d="M8 76c0-6 3-8 7-9a6 6 0 1 1 8 0c4 1 7 3 7 9M49 76c0-6 3-8 7-9a6 6 0 1 1 8 0c4 1 7 3 7 9M90 76c0-6 3-8 7-9a6 6 0 1 1 8 0c4 1 7 3 7 9" />,
  },
  // Bus windows with the street; the seats in front with their grab handles.
  bus: {
    view: (
      <>
        <path d="M4 6h112M4 46h112M44 6v40M96 6v40" />
        <path d="M4 40h112M12 40V20h14v20M26 40V28h10v12M17 26h4M17 32h4M54 40V16h16v24M60 23h4M60 30h4M84 40V31M84 31a7 7 0 1 1 .1 0" />
      </>
    ),
    near: <path d="M12 76V62c0-4 3-6 7-6h26c4 0 7 2 7 6v14M20 56v-5h24v5M68 76V62c0-4 3-6 7-6h26c4 0 7 2 7 6v14M76 56v-5h24v5" />,
  },
  // Rounded cabin windows with the wing and a cloud outside; seat backs with headrests below.
  plane: {
    view: (
      <>
        <rect x="8" y="6" width="28" height="38" rx="12" />
        <rect x="46" y="6" width="28" height="38" rx="12" />
        <rect x="84" y="6" width="28" height="38" rx="12" />
        <path d="M46 35l28-9M50.500 41l23.500-9M66 28.600l3-10.600h4.500M84 23.500l17-5.500 3-8M84 29l20-6.500M14 26h13a4 4 0 0 0-1-7.800 5.500 5.500 0 0 0-10.500 1.300A3.300 3.300 0 0 0 14 26z" />
      </>
    ),
    near: <path d="M6 76V65c0-4 2-6 6-6h20c4 0 6 2 6 6v11M13 59v-3c0-2 1-3 3-3h12c2 0 3 1 3 3v3M44 76V65c0-4 2-6 6-6h20c4 0 6 2 6 6v11M51 59v-3c0-2 1-3 3-3h12c2 0 3 1 3 3v3M82 76V65c0-4 2-6 6-6h20c4 0 6 2 6 6v11M89 59v-3c0-2 1-3 3-3h12c2 0 3 1 3 3v3" />,
  },
};

export default function UpcomingDrawing({ kind, className }: { kind: UpcomingKind; className?: string }) {
  const { view, near } = DRAWINGS[kind];
  return (
    <svg viewBox="0 0 120 80" className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <g strokeWidth="1.5">{view}</g>
      <g strokeWidth="3">{near}</g>
    </svg>
  );
}
