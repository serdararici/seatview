"use client";

// Full-screen venue scene: venue geometry, surroundings, seats, lights and the
// camera rig, plus the HTML overlay (venue name, view and light buttons,
// selected-seat ticket) on top.

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ceilingHeightAt, surfaceHeightAt } from "@/engine/layout/scenery";
import type { Seat, VenueConfig } from "@/engine/types";
import type { LightMode } from "@/theme";
import CameraRig from "./CameraRig";
import DebugProbe from "./DebugProbe";
import EndBlocks from "./EndBlocks";
import { CAMERA_FOV, overviewPose, seatPose, topDownPose } from "./poses";
import { detectQuality, lowerQuality, QUALITY, type Quality, qualityFromUrl } from "./quality";
import City from "./scenery/City";
import Colonnade from "./scenery/Colonnade";
import Lighting from "./scenery/Lighting";
import Sky from "./scenery/Sky";
import StageSet from "./scenery/StageSet";
import Terrain from "./scenery/Terrain";
import Trees from "./scenery/Trees";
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
  const [light, setLight] = useState<LightMode>("evening");
  const [quality, setQuality] = useState<Quality>("high");
  const [cuts, setCuts] = useState(0);
  const seat = selected === null ? null : seats[selected];
  const q = QUALITY[quality];

  // Deep link: ?view=top|overview, ?seat=<blockId>:<row>:<number> and
  // ?light=day|evening, read once on mount (the page itself is static).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const link = parseSeatLink(params.get("seat"), seats);
    const linkedView = params.get("view");
    const linkedLight = params.get("light");
    // Syncing from the URL (an external system) once on mount.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (link !== null) {
      setSelected(link);
      setView("seat");
    } else if (linkedView === "top" || linkedView === "overview") {
      setView(linkedView);
    }
    if (linkedLight === "day" || linkedLight === "evening") setLight(linkedLight);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [seats]);

  const selectSeat = useCallback((index: number) => {
    setSelected(index);
    setView("seat");
  }, []);
  const onCut = useCallback(() => setCuts((n) => n + 1), []);

  const isSample = venue.dataStatus === "sample";

  return (
    <div className={styles.root}>
      <Canvas
        className={styles.canvas}
        camera={{ fov: CAMERA_FOV, near: 0.1, far: 4000 }}
        dpr={q.dpr}
        shadows={q.shadowMap > 0 ? "soft" : false}
        onCreated={({ gl }) => {
          // Guess the quality tier from the device once the GL context exists.
          setQuality(detectQuality(gl.getContext()));
        }}
      >
        {/* Step down a tier when the frame rate stays low (not when forced by the URL). */}
        <PerformanceMonitor
          flipflops={2}
          onDecline={() => {
            if (!qualityFromUrl()) setQuality((x) => lowerQuality(x));
          }}
        />
        <Sky mode={light} />
        <Lighting venue={venue} mode={light} shadowMap={q.shadowMap} />
        <Terrain venue={venue} mode={light} />
        <Trees venue={venue} mode={light} share={q.treeShare} castShadow={q.treeShadows} />
        <City venue={venue} mode={light} share={q.cityShare} />
        <VenueModel venue={venue} mode={light} />
        <EndBlocks venue={venue} />
        <Colonnade venue={venue} mode={light} />
        <StageSet venue={venue} mode={light} beams={q.beams} />
        <SeatInstances
          seats={seats}
          seatColor={venue.appearance.seatColor}
          selected={selected}
          onSelect={selectSeat}
          detail={q.seatDetail}
        />
        <ViewCamera venue={venue} view={view} seat={seat} onCut={onCut} />
        {q.postprocessing && (
          // Post-processing renders to its own buffer, so tone mapping runs as
          // the last effect (the renderer's own tone mapping is bypassed).
          <EffectComposer multisampling={4}>
            <Bloom
              intensity={light === "evening" ? 0.9 : 0.15}
              luminanceThreshold={light === "evening" ? 0.85 : 1.1}
              luminanceSmoothing={0.2}
              mipmapBlur
            />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          </EffectComposer>
        )}
        <DebugProbe quality={quality} />
      </Canvas>

      {cuts > 0 && <div key={cuts} className={styles.cut} aria-hidden="true" />}

      <div className={styles.top}>
        <header className={styles.venue}>
          <h1 className={styles.venueName}>{venue.name}</h1>
          <p className={styles.venueMeta}>
            {venue.city}
            {isSample && <span className={styles.badge}>Sample data</span>}
          </p>
        </header>

        <div className={styles.controls}>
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
          <div className={styles.views} role="group" aria-label="Light">
            <button
              type="button"
              className={styles.button}
              aria-pressed={light === "evening"}
              onClick={() => setLight("evening")}
            >
              Evening show
            </button>
            <button type="button" className={styles.button} aria-pressed={light === "day"} onClick={() => setLight("day")}>
              Day
            </button>
          </div>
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
          {view === "seat" ? "Drag or use the arrow keys to look around." : "Click a seat to see its view."}
        </p>
      </footer>
    </div>
  );
}

/** Picks the camera pose for the current view; inside the Canvas to know its aspect ratio. */
function ViewCamera({ venue, view, seat, onCut }: { venue: VenueConfig; view: View; seat: Seat | null; onCut: () => void }) {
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
  const heightAt = useCallback((x: number, z: number) => surfaceHeightAt(venue, x, z), [venue]);
  const ceilingAt = useCallback((x: number, z: number) => ceilingHeightAt(venue, x, z), [venue]);
  return <CameraRig pose={pose} mode={seatView ? "seat" : "orbit"} heightAt={heightAt} ceilingAt={ceilingAt} onCut={onCut} />;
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
