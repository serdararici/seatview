"use client";

// Full-screen venue scene: venue geometry, seats and the camera rig, plus the
// HTML overlay (venue name, view buttons, selected-seat ticket) on top.

import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import type { Seat, VenueConfig } from "@/engine/types";
import { colors } from "@/theme";
import CameraRig from "./CameraRig";
import { CAMERA_FOV, overviewPose, seatPose, topDownPose } from "./poses";
import SeatInstances from "./SeatInstances";
import styles from "./SeatScene.module.css";
import VenueModel from "./VenueModel";

type View = "overview" | "top" | "seat";

interface Props {
  venue: VenueConfig;
  seats: Seat[];
}

export default function SeatScene({ venue, seats }: Props) {
  const [view, setView] = useState<View>("overview");
  const [selected, setSelected] = useState<number | null>(null);
  const seat = selected === null ? null : seats[selected];

  // Deep link: ?view=top|overview or ?seat=<blockId>:<row>:<number>, read once
  // on mount (the page itself is static). Lets a view be shared or reproduced.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const link = parseSeatLink(params.get("seat"), seats);
    const linkedView = params.get("view");
    // Syncing from the URL (an external system) once on mount.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (link !== null) {
      setSelected(link);
      setView("seat");
    } else if (linkedView === "top" || linkedView === "overview") {
      setView(linkedView);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [seats]);

  const selectSeat = (index: number) => {
    setSelected(index);
    setView("seat");
  };

  const isSample = venue.dataStatus === "sample";

  return (
    <div className={styles.root}>
      <Canvas className={styles.canvas} camera={{ fov: CAMERA_FOV, near: 0.1, far: 1500 }} dpr={[1, 2]}>
        <color attach="background" args={[colors.sky]} />
        <fog attach="fog" args={[colors.sky, 250, 700]} />
        <hemisphereLight args={[colors.text, colors.ground, 0.9]} />
        <directionalLight position={[20, 40, 30]} intensity={1.4} />
        <VenueModel venue={venue} />
        <SeatInstances seats={seats} selected={selected} onSelect={selectSeat} />
        <ViewCamera venue={venue} view={view} seat={seat} />
      </Canvas>

      <div className={styles.top}>
        <header className={styles.venue}>
          <h1 className={styles.venueName}>{venue.name}</h1>
          <p className={styles.venueMeta}>
            {venue.city}
            {isSample && <span className={styles.badge}>Sample data</span>}
          </p>
        </header>

        <div className={styles.views} role="group" aria-label="Camera view">
          <button
            type="button"
            className={styles.button}
            aria-pressed={view === "overview"}
            onClick={() => setView("overview")}
          >
            Overview
          </button>
          {/* Temporary: top-down view to check the generated layout. */}
          <button type="button" className={styles.button} aria-pressed={view === "top"} onClick={() => setView("top")}>
            Top view
          </button>
        </div>
      </div>

      <footer className={styles.bottom}>
        {/* Announced to screen readers when the selected seat changes. */}
        <div aria-live="polite">
          {seat && (
            <section className={styles.ticket} aria-label="Selected seat">
              <p className={styles.seatLabel}>
                Block {blockLabel(venue, seat.blockId)} · Row {seat.row} · Seat {seat.number}
              </p>
              <div className={styles.stub}>
                <p className={styles.estimate}>Estimated view</p>
                <p className={styles.status}>
                  {isSample
                    ? "Sample data: venue measurements are placeholders, not yet checked on site."
                    : "Based on venue measurements checked on site."}
                </p>
              </div>
            </section>
          )}
        </div>
        <p className={styles.hint}>
          {view === "seat"
            ? "Drag or use the arrow keys to look around."
            : "Click a seat to see its view."}
        </p>
      </footer>
    </div>
  );
}

/** Picks the camera pose for the current view; inside the Canvas to know its aspect ratio. */
function ViewCamera({ venue, view, seat }: { venue: VenueConfig; view: View; seat: Seat | null }) {
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const seatView = view === "seat" && seat !== null;
  // Only the framed views depend on the aspect; a resize must not reset the
  // head turn in the seat view.
  const framedAspect = seatView ? 0 : aspect;
  const pose = useMemo(() => {
    if (seatView && seat) return seatPose(seat, venue);
    if (view === "top") return topDownPose(venue, framedAspect);
    return overviewPose(venue, framedAspect);
  }, [seatView, view, seat, venue, framedAspect]);
  return <CameraRig pose={pose} mode={seatView ? "seat" : "orbit"} />;
}

/** Display label of a block, e.g. "c-sag" -> "C Sağ". */
function blockLabel(venue: VenueConfig, id: string): string {
  return venue.blocks.find((b) => b.id === id)?.label ?? id;
}

/** Index of the seat named by "<blockId>:<row>:<number>", or null. */
function parseSeatLink(value: string | null, seats: Seat[]): number | null {
  if (!value) return null;
  const [blockId, row, number] = value.split(":");
  const i = seats.findIndex((s) => s.blockId === blockId && s.row === Number(row) && s.number === Number(number));
  return i === -1 ? null : i;
}
