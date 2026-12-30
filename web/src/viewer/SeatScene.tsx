"use client";

// Full-screen venue scene and its overlay. Flow: venue (overview) → block
// (closer view, other blocks dimmed) → seat (first-person view and seat card).
// Rules (see navigation.ts): a click on any seat, in any view, seats the user
// there; a block letter zooms to its block. Every step is a browser history
// entry (?block=, ?seat=), so Back/Forward and Esc step back through the views
// the user visited.
// The overlay stays out of the way of the seats: one slim top bar (way back,
// seat finder, light, settings), a small finder button in the corner on
// phones, a hint on the first visit that lets clicks through, and the seat
// card (a slim strip on phones), shown once the camera has arrived.
// A picked seat glows for a moment before the camera leaves for it.
// Loading: a picture of the view first (Poster), then the live scene with what
// it cannot do without, then band, trees, city and surface textures (Later).

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import Link from "next/link";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EffectComposer } from "postprocessing";
import type * as THREE from "three";
import type { AudienceMode } from "@/engine/audience";
import { ceilingHeightAt, surfaceHeightAt } from "@/engine/layout/scenery";
import { audienceFor, withHairInFrontOf } from "@/engine/audience";
import { buildPickScene } from "@/engine/pick";
import type { BlockConfig, Seat, VenueConfig } from "@/engine/types";
import type { LightMode } from "@/theme";
import type { VenueImages } from "@/venueImages";
import Audience, { isNearSeat, NEAR_RADIUS } from "./Audience";
import { BlockLabelButtons, createLabelStore, LabelTracker, labelOrder } from "./BlockLabels";
import CameraRig from "./CameraRig";
import CaptureProbe, { captureRequested } from "./CaptureProbe";
import DebugProbe from "./DebugProbe";
import EndBlocks from "./EndBlocks";
import Later from "./Later";
import MaskProbe from "./MaskProbe";
import type { MoveKind } from "./cameraPath";
import { HINT_MS, HINT_TEXT, takeFirstHint } from "./firstHint";
import { blockName, CROWD_PARAM, seatLabel } from "./labels";
import { browserStore, motionEnabled, readMotionChoice, writeMotionChoice } from "./motionSetting";
import {
  afterSeatClick,
  blockPicked,
  escapeAction,
  labelsVisible,
  moveKindFor,
  type NavState,
  navFromSearch,
  navToSearch,
  OVERVIEW,
  parentOf,
  sameNav,
  seatLink,
  type View,
} from "./navigation";
import { blockPose, CAMERA_FOV, overviewPose, seatPose, topDownPose } from "./poses";
import { detectQuality, lowerQuality, lowerRatio, QUALITY, type Quality, qualityFromUrl } from "./quality";
import PickProbe from "./PickProbe";
import Poster, { type LoadStep } from "./Poster";
import Precompile from "./Precompile";
import City from "./scenery/City";
import Colonnade from "./scenery/Colonnade";
import Lighting from "./scenery/Lighting";
import Plateau from "./scenery/Plateau";
import SceneEnvironment from "./scenery/SceneEnvironment";
import Sky from "./scenery/Sky";
import StageSet, { StageGear } from "./scenery/StageSet";
import Terrain from "./scenery/Terrain";
import Trees from "./scenery/Trees";
import SeatCard from "./SeatCard";
import SeatFinder from "./SeatFinder";
import SeatHighlight from "./SeatHighlight";
import SeatInstances from "./SeatInstances";
import SeatPicker from "./SeatPicker";
import styles from "./SeatScene.module.css";
import SettingsMenu, { LightToggle } from "./SettingsMenu";
import { releaseSurfaces } from "./surfaces";
import VenueModel from "./VenueModel";

/** Post-processing, a separate download that weak devices skip. */
const Effects = lazy(() => import("./Effects"));

/** How long a picked seat glows before the camera leaves for it (ms). */
const GLOW_MS = 300;

interface Props {
  venue: VenueConfig;
  seats: Seat[];
  images: VenueImages;
}

/** What this page keeps in history.state: how many entries it added before this one. */
interface HistoryEntry {
  seatview: true;
  depth: number;
}

function historyDepth(state: unknown): number {
  const e = state as Partial<HistoryEntry> | null;
  return e?.seatview ? (e.depth ?? 0) : 0;
}

export default function SeatScene({ venue, seats, images }: Props) {
  // Current view and the camera move that leads to it (set together).
  const [nav, setNavState] = useState<{ at: NavState; kind: MoveKind }>({ at: OVERVIEW, kind: "orbit" });
  const { view, blockId, seat: selected } = nav.at;
  const navRef = useRef(nav.at);
  const depth = useRef(0);
  const [light, setLight] = useState<LightMode>("evening");
  const [quality, setQuality] = useState<Quality>("high");
  // Highest pixel ratio, lowered first when the frame rate stays low.
  const [ratioCap, setRatioCap] = useState(Infinity);
  // Start-up, step by step. The scene waits for the quality guess, so weak
  // devices never load what they do not need; frames are drawn once all
  // shaders are compiled (see Precompile).
  const [loadStep, setLoadStep] = useState<LoadStep>("page");
  const [complete, setComplete] = useState(false);
  const [capture, setCapture] = useState(false);
  const measured = loadStep !== "page";
  const compiled = loadStep === "compiled" || loadStep === "live";
  const live = loadStep === "live";
  const composer = useRef<EffectComposer>(null);
  const onBuilt = useCallback(() => setLoadStep("built"), []);
  const onCompiled = useCallback(() => setLoadStep("compiled"), []);
  const onLive = useCallback(() => setLoadStep("live"), []);
  // Trees and city wait for the band, the texture images for both: each builds on an idle page.
  const [bandShown, setBandShown] = useState(false);
  const onBand = useCallback(() => setBandShown(true), []);
  const onScenery = useCallback(() => {
    window.__seatviewComplete = true;
    // Two frames later the textures are on the surfaces as well.
    releaseSurfaces().then(() => requestAnimationFrame(() => requestAnimationFrame(() => setComplete(true))));
  }, []);
  const [cuts, setCuts] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(0);
  const [crowd, setCrowd] = useState<AudienceMode>("full");
  const [finderOpen, setFinderOpen] = useState(false);
  // Two buttons open the finder: in the bar (wide screens) or in the corner (phones).
  const finderInBar = useRef<HTMLButtonElement>(null);
  const finderInCorner = useRef<HTMLButtonElement>(null);
  const labelStore = useRef(createLabelStore());
  const labelBlocks = useMemo(() => labelOrder(venue), [venue]);
  const blockIds = useMemo(() => venue.blocks.map((b) => b.id), [venue]);
  const seat = view === "seat" && selected !== null ? seats[selected] : null;
  const block = blockId ? (venue.blocks.find((b) => b.id === blockId) ?? null) : null;
  const q = QUALITY[quality];
  const dpr = useMemo<[number, number]>(() => [q.dpr[0], Math.min(q.dpr[1], ratioCap)], [q, ratioCap]);

  // Camera motion ("Kamera geçişi"): on unless the user turned it off.
  const [savedMotion, setSavedMotion] = useState<boolean | null>(null);
  const animate = motionEnabled(savedMotion);

  // First-visit hint: shown once the scene is up, gone after a few seconds or the first press.
  const [hintOn, setHintOn] = useState(false);
  useEffect(() => {
    if (!hintOn) return;
    const hide = () => setHintOn(false);
    const t = setTimeout(hide, HINT_MS);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("keydown", hide, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("keydown", hide, true);
    };
  }, [hintOn]);
  const onDrawn = useCallback(() => {
    // The hint talks about picking a seat or a block: only where both are possible.
    if (navRef.current.view === "overview" && takeFirstHint(browserStore())) setHintOn(true);
  }, []);

  // The seat just picked, glowing until the camera leaves for it.
  const [chosen, setChosen] = useState<number | null>(null);
  const glow = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stopGlow = useCallback(() => {
    clearTimeout(glow.current);
    setChosen(null);
  }, []);
  useEffect(() => () => clearTimeout(glow.current), []);

  // Whether the camera has arrived at the current entry's view. A step taken
  // before that (a click during a move) replaces the entry instead of adding
  // one: Back and Esc only go through views the user actually reached.
  const reached = useRef(true);

  /** Moves to another view: a new history entry ("push") or in place of the current one. */
  const go = useCallback(
    (next: NavState, wanted: "push" | "replace" = "push") => {
      stopGlow(); // any other step cancels a pick that is still glowing
      const how = wanted === "push" && !reached.current ? "replace" : wanted;
      setNavState((prev) => {
        if (sameNav(prev.at, next)) return prev;
        return { at: next, kind: moveKindFor(prev.at.view, next.view) };
      });
      const url = new URL(window.location.href);
      const search = navToSearch(next, seats, url.searchParams).toString();
      if (search === url.searchParams.toString()) return;
      url.search = search;
      if (how === "push") depth.current += 1;
      reached.current = false;
      const entry: HistoryEntry = { seatview: true, depth: depth.current };
      if (how === "push") window.history.pushState(entry, "", url);
      else window.history.replaceState(entry, "", url);
    },
    [seats, stopGlow],
  );

  // On mount: the view from the link (?seat=, ?block=, ?view=top), ?light=,
  // ?crowd= and the motion setting (all external systems, read once).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linkedLight = params.get("light");
    const linkedCrowd = (Object.keys(CROWD_PARAM) as AudienceMode[]).find((m) => CROWD_PARAM[m] === params.get("crowd"));
    depth.current = historyDepth(window.history.state);
    window.history.replaceState({ seatview: true, depth: depth.current } satisfies HistoryEntry, "");
    const at = navFromSearch(params, seats, blockIds);
    /* eslint-disable react-hooks/set-state-in-effect */
    setSavedMotion(readMotionChoice(browserStore()));
    setCapture(captureRequested());
    setNavState({ at, kind: moveKindFor("overview", at.view) });
    if (linkedLight === "day" || linkedLight === "evening") setLight(linkedLight);
    if (linkedCrowd) setCrowd(linkedCrowd);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [seats, blockIds]);

  // Browser Back/Forward: show the view of that entry (the camera moves there).
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      depth.current = historyDepth(e.state);
      reached.current = false;
      stopGlow();
      const at = navFromSearch(new URLSearchParams(window.location.search), seats, blockIds);
      setFinderOpen(false);
      setNavState((prev) => (sameNav(prev.at, at) ? prev : { at, kind: moveKindFor(prev.at.view, at.view) }));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [seats, blockIds, stopGlow]);

  // Esc: one step back through the visited views (the seat finder handles its own Esc).
  const finderRef = useRef(finderOpen);
  useEffect(() => {
    navRef.current = nav.at;
    finderRef.current = finderOpen;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || finderRef.current) return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      const action = escapeAction(navRef.current, depth.current);
      if (action === "back") window.history.back();
      else if (action) go(action.replace, "replace");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  // Keep ?crowd= in step with the audience switch (same history entry).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (crowd !== "full") url.searchParams.set("crowd", CROWD_PARAM[crowd]);
    else url.searchParams.delete("crowd");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [crowd]);

  // A click on any seat, in any view, goes straight into that seat: it glows
  // first, so the user sees which one, then the camera dives in.
  const pickSeatIndex = useCallback(
    (index: number) => {
      clearTimeout(glow.current);
      setChosen(index);
      glow.current = setTimeout(() => go(afterSeatClick(navRef.current, seats, index)), GLOW_MS);
    },
    [go, seats],
  );
  const onCut = useCallback(() => setCuts((n) => n + 1), []);

  const toOverview = () => go(OVERVIEW);
  const toBlock = () => go(parentOf(nav.at));
  const pickBlock = useCallback((id: string) => go(blockPicked(id)), [go]);
  const closeFinder = useCallback(() => {
    setFinderOpen(false);
    // Return focus to the button that opened the panel.
    requestAnimationFrame(() => [finderInBar, finderInCorner].forEach((b) => b.current?.offsetParent && b.current.focus()));
  }, []);
  const findSeat = (b: string, row: number, number: number) => {
    const i = seats.findIndex((x) => x.blockId === b && x.row === row && x.number === number);
    if (i === -1) return;
    setFinderOpen(false);
    pickSeatIndex(i);
  };
  const setMotion = (on: boolean) => {
    writeMotionChoice(browserStore(), on);
    setSavedMotion(on);
  };
  const labelsOn = labelsVisible(view, finderOpen);

  // Seated people: drawn by Audience and used for picking, so a click on a
  // head picks that person's seat.
  const people = useMemo(() => withHairInFrontOf(audienceFor(seats, seat ? selected : null, crowd), seats, Object.keys(images.seats)), [images, seats, seat, selected, crowd]);

  // Hovered seat (mouse only). The label is written straight to the DOM; React
  // only re-renders when the seat under the pointer changes.
  const [hovered, setHovered] = useState<number | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const tipSeat = useRef<number | null>(null);
  const onHover = useCallback(
    (i: number | null, x: number, y: number) => {
      setHovered(i);
      const el = tip.current;
      if (!el) return;
      if (i === null) {
        el.hidden = true;
        tipSeat.current = null;
        return;
      }
      if (tipSeat.current !== i) {
        el.textContent = seatLabel(venue, seats[i]);
        tipSeat.current = i;
      }
      el.hidden = false;
      // Below right of the pointer, kept inside the window.
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = Math.min(x + 14, window.innerWidth - w - 8);
      const top = y + 18 + h > window.innerHeight - 8 ? y - h - 10 : y + 18;
      el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    },
    [venue, seats],
  );

  // Near (detailed) people around the seat: the seat the camera last arrived
  // at plus the current target. During a move both stay detailed; the old one
  // is dropped only on arrival, when the camera is already far from it, so
  // the switch between models is never seen up close.
  const target = seat ? selected : null;
  const [arrived, setArrived] = useState<number | null>(null);
  const targetRef = useRef(target);
  useEffect(() => {
    targetRef.current = target;
  });
  // The card waits for the camera: hidden while it moves, shown on arrival.
  const [moving, setMoving] = useState(false);
  const onDepart = useCallback(() => {
    setMoving(true);
    onHover(null, 0, 0); // the seat under the pointer changes with the view
  }, [onHover]);
  const onArrive = useCallback(() => {
    reached.current = true;
    setMoving(false);
    setArrived(targetRef.current);
  }, []);
  const cardOn = seat !== null && !moving && arrived === selected && !finderOpen;
  const nearCenters = useMemo(() => [...new Set([arrived, target].filter((n): n is number => n !== null))], [arrived, target]);

  // What a click can hit: the drawn people and seats, and the scenery in front of them.
  const pickScene = useMemo(() => buildPickScene(venue, seats, people, (i) => !isNearSeat(seats, nearCenters, i, Math.max(NEAR_RADIUS, q.midRadius))), [venue, seats, people, nearCenters, q.midRadius]);

  return (
    <main className={styles.root} data-overlay>
      <Canvas
        className={styles.canvas}
        data-canvas
        role="group"
        camera={{ fov: CAMERA_FOV, near: 0.1, far: 4000 }}
        dpr={dpr}
        frameloop={compiled && !capture ? "always" : "never"}
        shadows={q.shadowMap > 0 ? "soft" : false}
        aria-label={`${venue.name} 3B görünümü`}
        onCreated={({ gl }) => {
          // Guess the quality tier from the device once the GL context exists.
          setQuality(detectQuality(gl.getContext()));
          setLoadStep("device");
        }}
      >
        {/* Nothing is built before the tier is known (and the post-processing code is there):
            another tier needs other shaders, and compiling them twice doubles the wait. */}
        {measured && (
          <Suspense fallback={null}>
            {/* When the frame rate stays low: fewer pixels first, then a lower tier, which
                rebuilds parts of the scene (not when the tier is forced by the URL). */}
            <PerformanceMonitor
              flipflops={4}
              onDecline={() => {
                if (qualityFromUrl()) return;
                const less = lowerRatio(quality, Math.min(window.devicePixelRatio, dpr[1]));
                if (less !== null) setRatioCap(less);
                else setQuality(lowerQuality(quality));
              }}
            />
            <Sky mode={light} />
            <Lighting venue={venue} mode={light} shadowMap={q.shadowMap} />
            {q.environment && <SceneEnvironment mode={light} />}
            <Terrain venue={venue} mode={light} textures={q.textures} />
            <VenueModel venue={venue} mode={light} textures={q.textures} />
            <EndBlocks venue={venue} />
            <Colonnade venue={venue} mode={light} textures={q.textures} glow={q.beams} />
            <Plateau venue={venue} mode={light} />
            <StageSet venue={venue} mode={light} beams={q.beams} textures={q.textures} />
            <SeatInstances
              seats={seats}
              seatColor={venue.appearance.seatColor}
              selected={seat ? selected : null}
              hovered={hovered}
              worn={q.textures}
              detail={q.seatDetail}
              focusBlock={view === "block" ? blockId : null}
            />
            <Audience seats={seats} people={people} nearCenters={nearCenters} quality={quality} midRadius={q.midRadius} mode={light} detailed={live} buffered={q.postprocessing} animate={animate} />
            <SeatPicker scene={pickScene} ignore={seat ? selected : null} onHover={onHover} onPick={pickSeatIndex} />
            <SeatHighlight seats={seats} people={people} index={chosen ?? hovered} tone={chosen !== null ? "chosen" : "hover"} complete={complete} buffered={q.postprocessing} />
            <LabelTracker blocks={labelBlocks} store={labelStore} enabled={labelsOn} edge={view === "block"} />
            <ViewCamera
              venue={venue}
              view={view}
              block={block}
              seat={seat}
              kind={nav.kind}
              animate={animate}
              onCut={onCut}
              onDepart={onDepart}
              onArrive={onArrive}
              sheetHeight={cardOn ? sheetHeight : 0}
            />
            <CaptureProbe />
            <Later when={live} buffered={q.postprocessing} onShown={onBand}>
              <StageGear venue={venue} fine={q.beams} buffered={q.postprocessing} animate={animate} />
            </Later>
            <Later when={bandShown} buffered={q.postprocessing} onShown={onScenery}>
              <Trees venue={venue} mode={light} share={q.treeShare} cards={q.leafCards} castShadow={q.treeShadows} />
              <City venue={venue} mode={light} share={q.cityShare} />
            </Later>
            {q.postprocessing && <Effects light={light} occlusion={q.occlusion} moving={moving} composer={composer} />}
            <DebugProbe quality={quality} seats={seats} people={people} />
            <MaskProbe venue={venue} seats={seats} />
            <WhenDrawn onDrawn={onDrawn} />
            <PickProbe ignore={seat ? selected : null} />
            {compiled && <FirstFrame onLive={onLive} />}
            <Precompile buffered={q.postprocessing} composer={composer} onStart={onBuilt} onReady={onCompiled} />
          </Suspense>
        )}
      </Canvas>

      <Poster images={images} step={loadStep} complete={complete} />

      {cuts > 0 && <div key={cuts} className={styles.cut} aria-hidden="true" />}

      <BlockLabelButtons
        blocks={labelBlocks}
        store={labelStore}
        visible={labelsOn}
        activeId={view === "block" ? blockId : null}
        name={blockName}
        onPick={pickBlock}
      />

      <div ref={tip} className={styles.tip} hidden aria-hidden="true" />

      <header
        className={[styles.bar, view === "block" || view === "seat" ? styles.barDeep : "", view === "seat" ? styles.barSeat : ""].join(" ")}
        ref={(el) => {
          labelStore.current.top = el;
        }}
      >
        <Link href="/" className={styles.wordmark} aria-label="seatview ana sayfa">
          seatview
        </Link>

        <nav aria-label="Konum" className={styles.crumbs}>
          <ol>
            <li>
              <Link href="/#mekanlar">Mekânlar</Link>
            </li>
            <li>
              {view === "overview" || view === "top" ? (
                <span aria-current="page">{venue.name}</span>
              ) : (
                <button type="button" onClick={toOverview}>
                  {venue.name}
                </button>
              )}
            </li>
            {block && view !== "overview" && (
              <li>
                {view === "block" ? (
                  <span aria-current="page">{blockName(block)}</span>
                ) : (
                  <button type="button" onClick={toBlock}>
                    {blockName(block)}
                  </button>
                )}
              </li>
            )}
            {seat && (
              <li>
                <span aria-current="page">
                  {seat.row}. sıra, {seat.number} numara
                </span>
              </li>
            )}
          </ol>
        </nav>

        {(view === "block" || view === "seat") && (
          <nav className={styles.back} aria-label="Geri dön">
            {view === "seat" ? (
              <>
                <button type="button" className={styles.backStep} onClick={toBlock}>
                  <BackArrow />
                  Başka koltuk
                </button>
                <button type="button" className={styles.backAll} onClick={toOverview}>
                  Tüm bloklar
                </button>
              </>
            ) : (
              <button type="button" className={styles.backStep} onClick={toOverview}>
                <BackArrow />
                Tüm bloklar
              </button>
            )}
          </nav>
        )}

        <div className={styles.barEnd}>
          <button ref={finderInBar} type="button" className={styles.finderInBar} aria-expanded={finderOpen} onClick={() => setFinderOpen(true)}>
            <SeatIcon />
            Biletindeki koltuğu bul
          </button>
          <LightToggle light={light} onLight={setLight} />
          <SettingsMenu motion={animate} onMotion={setMotion} light={light} onLight={setLight} />
        </div>
      </header>

      {hintOn && view === "overview" && !finderOpen && (
        <p className={styles.hint} role="status">
          {HINT_TEXT}
        </p>
      )}

      {view !== "seat" && !finderOpen && (
        <button
          ref={(el) => {
            finderInCorner.current = el;
            labelStore.current.corner = el;
          }}
          type="button"
          className={styles.finderInCorner}
          aria-expanded={finderOpen}
          onClick={() => setFinderOpen(true)}
        >
          <SeatIcon />
          Koltuk bul
        </button>
      )}

      {finderOpen && <SeatFinder venue={venue} initialBlock={blockId} name={blockName} onFind={findSeat} onClose={closeFinder} />}

      {cardOn && (
        <SeatCard
          key={seatLink(seat)}
          venue={venue}
          seats={seats}
          index={selected!}
          crowd={crowd}
          onCrowd={setCrowd}
          onHeight={setSheetHeight}
        />
      )}
    </main>
  );
}

/**
 * Picks the camera pose for the current view; inside the Canvas to know its
 * aspect ratio. With a bottom sheet open, the projection is shifted up by half
 * the sheet height so the stage stays centered in the visible part.
 */
function ViewCamera({
  venue,
  view,
  block,
  seat,
  kind,
  animate,
  onCut,
  onDepart,
  onArrive,
  sheetHeight,
}: {
  venue: VenueConfig;
  view: View;
  block: BlockConfig | null;
  seat: Seat | null;
  kind: MoveKind;
  animate: boolean;
  onCut: () => void;
  onDepart: () => void;
  onArrive: () => void;
  sheetHeight: number;
}) {
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const mode = seat ? "seat" : view === "block" && block ? "block" : view === "top" ? "top" : "overview";
  // Only the framed views depend on the aspect; a resize must not reset the
  // head turn in the seat view.
  const framedAspect = mode === "overview" || mode === "top" ? aspect : 0;
  const pose = useMemo(() => {
    if (mode === "seat" && seat) return seatPose(seat, venue);
    if (mode === "block" && block) return blockPose(block);
    if (mode === "top") return topDownPose(venue, framedAspect);
    return overviewPose(venue, framedAspect);
  }, [mode, seat, block, venue, framedAspect]);
  const heightAt = useCallback((x: number, z: number) => surfaceHeightAt(venue, x, z), [venue]);
  const ceilingAt = useCallback((x: number, z: number) => ceilingHeightAt(venue, x, z), [venue]);

  // Shift the picture up while a bottom sheet covers the lower part. The shift
  // eases in and out (the card appears after arrival; a snap would look like a cut).
  useFrame(({ camera, size }, dt) => {
    const cam = camera as THREE.PerspectiveCamera;
    const want = sheetHeight > 0 ? sheetHeight / 2 : 0;
    const has = cam.view?.enabled ? cam.view.offsetY : 0;
    if (Math.abs(want - has) < 0.5) {
      if (want === 0 && cam.view?.enabled) cam.clearViewOffset();
      else if (want > 0 && has !== want) cam.setViewOffset(size.width, size.height, 0, want, size.width, size.height);
      return;
    }
    const step = animate ? 1 - Math.exp(-Math.min(dt, 0.1) * 7) : 1;
    const next = has + (want - has) * step;
    // A positive y offset moves the view window down, i.e. the picture up.
    cam.setViewOffset(size.width, size.height, 0, next, size.width, size.height);
  });

  return (
    <CameraRig
      pose={pose}
      kind={kind}
      mode={mode === "seat" ? "seat" : "orbit"}
      animate={animate}
      heightAt={heightAt}
      ceilingAt={ceilingAt}
      onCut={onCut}
      onDepart={onDepart}
      onArrive={onArrive}
    />
  );
}

/** Calls back when the first frame has been drawn (at the start of the second). */
function FirstFrame({ onLive }: { onLive: () => void }) {
  const frames = useRef(0);
  useFrame(() => {
    if (++frames.current === 2) onLive();
  });
  return null;
}

/**
 * Calls back once the scene runs smoothly enough to be looked at: the first
 * frames compile shaders and can take seconds on a cold start.
 */
function WhenDrawn({ onDrawn }: { onDrawn: () => void }) {
  const quick = useRef(0);
  useFrame((_, dt) => {
    if (quick.current >= 10) return;
    quick.current = dt < 0.2 ? quick.current + 1 : 0;
    if (quick.current === 10) onDrawn();
  });
  return null;
}

/** Left arrow for the step back (decorative; the button text says where it goes). */
function BackArrow() {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}

/** A seat from the side (decorative). */
function SeatIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M5 2.5 7 11.5h7.5M5.5 15h9M14.5 11.5v6M7 11.5v6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}
