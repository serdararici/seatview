"use client";

// Full-screen venue scene and its overlay. Flow: venue (overview) → block
// (closer view, other blocks dimmed) → seat (first-person view and seat card).
// Rules (see navigation.ts): a click on any seat, in any view, seats the user
// there; a block letter zooms to its block. Every step is a browser history
// entry (?block=, ?seat=), so Back/Forward and Esc step back through the views
// the user visited.
// The overlay: a top bar with breadcrumb, the camera motion switch, the light
// toggle and the way back ("Başka koltuk", "Tüm bloklar"), a short hint, and
// the seat card (a bottom sheet on phones that never covers the stage), shown
// once the camera has arrived.

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, ToneMapping } from "@react-three/postprocessing";
import Link from "next/link";
import { ToneMappingMode } from "postprocessing";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type * as THREE from "three";
import type { AudienceMode } from "@/engine/audience";
import { ceilingHeightAt, surfaceHeightAt } from "@/engine/layout/scenery";
import { seatViewInfo } from "@/engine/seatInfo";
import { audienceFor, seatedTop } from "@/engine/audience";
import { type Occluder, type SightLevel, sightline } from "@/engine/sightline";
import type { BlockConfig, Seat, VenueConfig } from "@/engine/types";
import type { LightMode } from "@/theme";
import Audience from "./Audience";
import { BlockLabelButtons, createLabelStore, LabelTracker, labelOrder } from "./BlockLabels";
import CameraRig from "./CameraRig";
import DebugProbe from "./DebugProbe";
import MaskProbe from "./MaskProbe";
import EndBlocks from "./EndBlocks";
import type { MoveKind } from "./cameraPath";
import { motionEnabled, readMotionChoice, showMotionNotice, writeMotionChoice } from "./motionSetting";
import {
  afterSeatClick,
  blockPicked,
  escapeAction,
  hintFor,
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
import { detectQuality, lowerQuality, QUALITY, type Quality, qualityFromUrl } from "./quality";
import City from "./scenery/City";
import Colonnade from "./scenery/Colonnade";
import Lighting from "./scenery/Lighting";
import Plateau from "./scenery/Plateau";
import Sky from "./scenery/Sky";
import StageSet from "./scenery/StageSet";
import Terrain from "./scenery/Terrain";
import Trees from "./scenery/Trees";
import SeatFinder from "./SeatFinder";
import SeatInstances from "./SeatInstances";
import styles from "./SeatScene.module.css";
import VenueModel from "./VenueModel";

/** Below this width the seat card is a bottom sheet (px; matches the CSS). */
const SHEET_BREAKPOINT = 720;

/** Audience modes as they appear in the link (?crowd=) and on the buttons. */
const CROWD_PARAM: Record<AudienceMode, string> = { empty: "bos", full: "dolu", tall: "uzun" };
const CROWD_LABEL: Record<AudienceMode, string> = { empty: "Boş", full: "Dolu", tall: "Önümde uzun biri var" };

const SIGHT_LABEL: Record<SightLevel, string> = { clear: "Açık", partial: "Kısmen kapalı", restricted: "Kısıtlı" };
const REASON_LABEL: Record<Occluder, string> = {
  person: "öndeki seyirciler",
  tallPerson: "öndeki uzun seyirci",
  column: "sahne direği",
  roof: "sahne çatısı",
  screen: "LED ekran",
  booth: "teknik kabin",
  wall: "duvar ve çit",
};

interface Props {
  venue: VenueConfig;
  seats: Seat[];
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

/** Hover label: "L blok, 12. sıra, 8 numara". */
function seatLabel(venue: VenueConfig, s: Seat): string {
  const b = venue.blocks.find((x) => x.id === s.blockId);
  return `${b ? blockName(b) : s.blockId}, ${s.row}. sıra, ${s.number} numara`;
}

export default function SeatScene({ venue, seats }: Props) {
  // Current view and the camera move that leads to it (set together).
  const [nav, setNavState] = useState<{ at: NavState; kind: MoveKind }>({ at: OVERVIEW, kind: "orbit" });
  const { view, blockId, seat: selected } = nav.at;
  const depth = useRef(0);
  const [light, setLight] = useState<LightMode>("evening");
  const [quality, setQuality] = useState<Quality>("high");
  const [cuts, setCuts] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(0);
  const [crowd, setCrowd] = useState<AudienceMode>("full");
  const [finderOpen, setFinderOpen] = useState(false);
  const finderButton = useRef<HTMLButtonElement>(null);
  const labelStore = useRef(createLabelStore());
  const labelBlocks = useMemo(() => labelOrder(venue), [venue]);
  const blockIds = useMemo(() => venue.blocks.map((b) => b.id), [venue]);
  const seat = view === "seat" && selected !== null ? seats[selected] : null;
  const block = blockId ? (venue.blocks.find((b) => b.id === blockId) ?? null) : null;
  const q = QUALITY[quality];

  // Camera motion ("Kamera geçişi"): a saved choice wins; otherwise follow the system.
  const [savedMotion, setSavedMotion] = useState<boolean | null>(null);
  const [systemReduced, setSystemReduced] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [replay, setReplay] = useState(0);
  const animate = motionEnabled(savedMotion, systemReduced);
  const notice = showMotionNotice(savedMotion, systemReduced, cuts > 0, noticeDismissed);

  // Whether the camera has arrived at the current entry's view. A step taken
  // before that (a click during a move) replaces the entry instead of adding
  // one: Back and Esc only go through views the user actually reached.
  const reached = useRef(true);

  /** Moves to another view: a new history entry ("push") or in place of the current one. */
  const go = useCallback(
    (next: NavState, wanted: "push" | "replace" = "push") => {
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
    [seats],
  );

  // On mount: the view from the link (?seat=, ?block=, ?view=top), ?light=,
  // ?crowd= and the motion setting (all external systems, read once).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linkedLight = params.get("light");
    const linkedCrowd = (Object.keys(CROWD_PARAM) as AudienceMode[]).find((m) => CROWD_PARAM[m] === params.get("crowd"));
    let store: Storage | null = null;
    try {
      store = window.localStorage;
    } catch {
      store = null;
    }
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    depth.current = historyDepth(window.history.state);
    window.history.replaceState({ seatview: true, depth: depth.current } satisfies HistoryEntry, "");
    const at = navFromSearch(params, seats, blockIds);
    /* eslint-disable react-hooks/set-state-in-effect */
    setSavedMotion(readMotionChoice(store));
    setSystemReduced(media.matches);
    setNavState({ at, kind: moveKindFor("overview", at.view) });
    if (linkedLight === "day" || linkedLight === "evening") setLight(linkedLight);
    if (linkedCrowd) setCrowd(linkedCrowd);
    /* eslint-enable react-hooks/set-state-in-effect */
    const onMedia = () => setSystemReduced(media.matches);
    media.addEventListener("change", onMedia);
    return () => media.removeEventListener("change", onMedia);
  }, [seats, blockIds]);

  // Browser Back/Forward: show the view of that entry (the camera moves there).
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      depth.current = historyDepth(e.state);
      reached.current = false;
      const at = navFromSearch(new URLSearchParams(window.location.search), seats, blockIds);
      setFinderOpen(false);
      setNavState((prev) => (sameNav(prev.at, at) ? prev : { at, kind: moveKindFor(prev.at.view, at.view) }));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [seats, blockIds]);

  // Esc: one step back through the visited views (the seat finder handles its own Esc).
  const navRef = useRef(nav.at);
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

  // A click on any seat, in any view, goes straight into that seat.
  const onSeatClick = useCallback((index: number) => go(afterSeatClick(navRef.current, seats, index)), [go, seats]);
  const onCut = useCallback(() => setCuts((n) => n + 1), []);

  const toOverview = () => go(OVERVIEW);
  const toBlock = () => go(parentOf(nav.at));
  const pickBlock = useCallback((id: string) => go(blockPicked(id)), [go]);
  const closeFinder = useCallback(() => {
    setFinderOpen(false);
    // Return focus to the button that opened the panel.
    requestAnimationFrame(() => finderButton.current?.focus());
  }, []);
  const findSeat = (b: string, row: number, number: number) => {
    const i = seats.findIndex((x) => x.blockId === b && x.row === row && x.number === number);
    if (i === -1) return;
    setFinderOpen(false);
    go(afterSeatClick(nav.at, seats, i));
  };
  const setMotion = (on: boolean) => {
    let store: Storage | null = null;
    try {
      store = window.localStorage;
    } catch {
      store = null;
    }
    writeMotionChoice(store, on);
    setSavedMotion(on);
  };
  const turnOnFromNotice = () => {
    setMotion(true);
    // Play the move that was just skipped, once.
    setReplay((n) => n + 1);
  };
  const labelsOn = labelsVisible(view, finderOpen);

  // Seated people: drawn by Audience and used for the click boxes, so a click
  // on a head picks that person's seat.
  const people = useMemo(() => audienceFor(seats, seat ? selected : null, crowd), [seats, seat, selected, crowd]);
  const occupantTop = useMemo(() => {
    const top = new Float32Array(seats.length);
    for (const p of people) top[p.seatIndex] = seatedTop(p);
    return top;
  }, [seats, people]);

  // Hover label (mouse only), written straight to the DOM: no re-render per pointer move.
  const tip = useRef<HTMLDivElement>(null);
  const tipSeat = useRef<number | null>(null);
  const onHover = useCallback(
    (i: number | null, x: number, y: number) => {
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
  const onDepart = useCallback(() => setMoving(true), []);
  const onArrive = useCallback(() => {
    reached.current = true;
    setMoving(false);
    setArrived(targetRef.current);
  }, []);
  const cardOn = seat !== null && !moving && arrived === selected;
  const nearCenters = useMemo(() => [...new Set([arrived, target].filter((n): n is number => n !== null))], [arrived, target]);

  // On phones the breadcrumb scrolls sideways: keep its last (current) item in view.
  const crumbs = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = crumbs.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [view, blockId, seat]);

  const isSample = venue.dataStatus === "sample";
  const hint = hintFor(view);

  return (
    <div className={styles.root}>
      <Canvas
        className={styles.canvas}
        camera={{ fov: CAMERA_FOV, near: 0.1, far: 4000 }}
        dpr={q.dpr}
        shadows={q.shadowMap > 0 ? "soft" : false}
        aria-label={`${venue.name} 3B görünümü`}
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
        <Plateau venue={venue} mode={light} />
        <StageSet venue={venue} mode={light} beams={q.beams} />
        <SeatInstances
          seats={seats}
          seatColor={venue.appearance.seatColor}
          selected={seat ? selected : null}
          onSelect={onSeatClick}
          detail={q.seatDetail}
          focusBlock={view === "block" ? blockId : null}
          occupantTop={occupantTop}
          onHover={onHover}
        />
        <Audience seats={seats} people={people} nearCenters={nearCenters} lowDetail={quality === "low"} />
        <LabelTracker blocks={labelBlocks} store={labelStore} enabled={labelsOn} edge={view === "block"} />
        <ViewCamera
          venue={venue}
          view={view}
          block={block}
          seat={seat}
          kind={nav.kind}
          animate={animate}
          replay={replay}
          onCut={onCut}
          onDepart={onDepart}
          onArrive={onArrive}
          sheetHeight={cardOn ? sheetHeight : 0}
        />
        {q.postprocessing && (
          // Post-processing renders to its own buffer, so tone mapping runs as
          // the last effect (the renderer's own tone mapping is bypassed).
          <EffectComposer multisampling={4}>
            <Bloom
              intensity={light === "evening" ? 0.8 : 0.15}
              // High enough that lit faces and clothes in the front rows do not bloom.
              luminanceThreshold={light === "evening" ? 1.05 : 1.15}
              luminanceSmoothing={0.2}
              mipmapBlur
            />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          </EffectComposer>
        )}
        <DebugProbe quality={quality} seats={seats} people={people} />
        <MaskProbe venue={venue} seats={seats} />
      </Canvas>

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
        className={styles.bar}
        ref={(el) => {
          labelStore.current.top = el;
        }}
      >
        <Link href="/" className={styles.wordmark} aria-label="seatview ana sayfa">
          seatview
        </Link>

        <nav aria-label="Konum" className={styles.crumbs}>
          <ol ref={crumbs}>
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

        <button type="button" role="switch" aria-checked={animate} className={styles.motion} onClick={() => setMotion(!animate)}>
          <span className={styles.motionTrack} aria-hidden="true" />
          Kamera geçişi
        </button>

        <div className={styles.light} role="group" aria-label="Işık">
          <button type="button" aria-pressed={light === "evening"} onClick={() => setLight("evening")}>
            Akşam
          </button>
          <button type="button" aria-pressed={light === "day"} onClick={() => setLight("day")}>
            Gündüz
          </button>
        </div>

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

        {notice && (
          <div className={styles.notice} role="status">
            <p>Cihazında animasyonlar kapalı.</p>
            <button type="button" className={styles.noticeOn} onClick={turnOnFromNotice}>
              Kamera geçişini aç
            </button>
            <button type="button" className={styles.noticeClose} onClick={() => setNoticeDismissed(true)} aria-label="Bildirimi kapat">
              <CloseIcon />
            </button>
          </div>
        )}
      </header>

      {hint && !finderOpen && (
        <div
          className={styles.hint}
          ref={(el) => {
            labelStore.current.bottom = el;
          }}
        >
          <p role="status">
            {hint}
            {isSample && <span className={styles.sampleTag}>Örnek veri</span>}
          </p>
          <button ref={finderButton} type="button" className={styles.finderOpen} aria-expanded={finderOpen} onClick={() => setFinderOpen(true)}>
            Biletindeki koltuğu bul
          </button>
        </div>
      )}

      {finderOpen && <SeatFinder venue={venue} initialBlock={blockId} name={blockName} onFind={findSeat} onClose={closeFinder} />}

      {cardOn && (
        <SeatCard
          key={seatLink(seat)}
          venue={venue}
          seats={seats}
          index={selected!}
          isSample={isSample}
          crowd={crowd}
          onCrowd={setCrowd}
          onHeight={setSheetHeight}
        />
      )}
    </div>
  );
}

interface CardProps {
  venue: VenueConfig;
  seats: Seat[];
  index: number;
  isSample: boolean;
  crowd: AudienceMode;
  onCrowd: (m: AudienceMode) => void;
  /** Reports the card height on phones (0 on wide screens) to shift the 3D view. */
  onHeight: (px: number) => void;
}

/** The selected seat: painted row and seat numbers, distance, angle, actions. */
function SeatCard({ venue, seats, index, isSample, crowd, onCrowd, onHeight }: CardProps) {
  const ref = useRef<HTMLElement>(null);
  const [shared, setShared] = useState<"idle" | "copied" | "failed">("idle");
  const seat = seats[index];
  const info = seatViewInfo(venue, seat);
  // Sight line for this seat and audience (84 weighted rays; a few ms).
  const sight = useMemo(() => sightline(venue, seats, index, crowd), [venue, seats, index, crowd]);
  const block = venue.blocks.find((b) => b.id === seat.blockId)!;

  // Measure the card on phones (bottom sheet) so the 3D view can keep the stage above it.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const report = () => onHeight(window.innerWidth < SHEET_BREAKPOINT ? el.offsetHeight : 0);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    window.addEventListener("resize", report);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", report);
      onHeight(0);
    };
  }, [onHeight]);

  const share = async () => {
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("seat", seatLink(seat));
    if (crowd !== "full") url.searchParams.set("crowd", CROWD_PARAM[crowd]);
    try {
      await navigator.clipboard.writeText(url.toString());
      setShared("copied");
    } catch {
      setShared("failed");
    }
  };

  return (
    <section ref={ref} className={styles.card} aria-labelledby="seat-title">
      <div className={styles.cardHead}>
        <h2 id="seat-title" className={styles.cardBlock}>
          {blockName(block)}
          <span className="sr-only">
            , {seat.row}. sıra, {seat.number} numaralı koltuk
          </span>
        </h2>
        <p className={styles.estimate}>Tahmini görünüm</p>
      </div>

      {/* Signature: row and seat as painted numerals. */}
      <div className={styles.numerals} aria-hidden="true">
        <div>
          <span className={styles.numLabel}>Sıra</span>
          <span className={styles.num}>{seat.row}</span>
        </div>
        <div>
          <span className={styles.numLabel}>Koltuk</span>
          <span className={styles.num}>{seat.number}</span>
        </div>
      </div>

      <dl className={styles.facts}>
        <div>
          <dt>Sahneye uzaklık</dt>
          <dd>{Math.round(info.distance)} m</dd>
        </div>
        <div>
          <dt>Bakış açısı</dt>
          <dd>
            {info.facing === "front" ? "Karşıdan" : "Yandan"} <span className={styles.deg}>{Math.round(info.angleDeg)}°</span>
          </dd>
        </div>
      </dl>

      <div className={styles.sight}>
        <p>
          <span className={styles.sightLabel}>Sahne görüşü:</span>{" "}
          <strong className={styles[`sight_${sight.level}`]}>{SIGHT_LABEL[sight.level]}</strong>
          {/* A reason only when the view is not clear. */}
          {sight.mainReason && sight.level !== "clear" && <span className={styles.sightReason}> ({REASON_LABEL[sight.mainReason]})</span>}
        </p>
        <p className={styles.sightNote}>
          Sahnenin yaklaşık %{Math.round(sight.visible * 100)} kadarı görünüyor; tahmini, çünkü sıra yükseklikleri ölçülmedi.
        </p>
      </div>

      <div className={styles.crowd} role="group" aria-label="Seyirci">
        {(Object.keys(CROWD_LABEL) as AudienceMode[]).map((m) => (
          <button key={m} type="button" aria-pressed={crowd === m} onClick={() => onCrowd(m)}>
            {CROWD_LABEL[m]}
          </button>
        ))}
      </div>

      {isSample && <p className={styles.status}>Örnek veri: mekân ölçüleri yerinde doğrulanmadı.</p>}

      {/* The way back ("Başka koltuk", "Tüm bloklar") sits in the top bar, always visible. */}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={share}>
          Paylaş
        </button>
      </div>
      <p className={styles.shareStatus} role="status">
        {shared === "copied" && "Bağlantı kopyalandı."}
        {shared === "failed" && "Kopyalanamadı; adres çubuğundaki bağlantıyı kullanabilirsin."}
      </p>
      <p className={styles.dragHint}>Etrafına bakmak için sürükle ya da ok tuşlarını kullan.</p>
    </section>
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
  replay,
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
  replay: number;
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
      replay={replay}
      heightAt={heightAt}
      ceilingAt={ceilingAt}
      onCut={onCut}
      onDepart={onDepart}
      onArrive={onArrive}
    />
  );
}

/** "L" → "L blok", "C Sağ" → "C Sağ blok"; word labels ("Loca Önü", "Protokol") stay as they are. */
function blockName(block: BlockConfig): string {
  return block.label.length <= 2 || /^C (Sağ|Sol)$/.test(block.label) ? `${block.label} blok` : block.label;
}

/** Left arrow for the step back (decorative; the button text says where it goes). */
function BackArrow() {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M5 5l10 10M15 5 5 15" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
