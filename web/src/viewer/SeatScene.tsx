"use client";

// Full-screen venue scene and its overlay. Flow: venue (overview) → block
// (closer view, other blocks dimmed) → seat (first-person view and seat card).
// The overlay: a top bar with breadcrumb and the light toggle, a short hint,
// and the seat card (a bottom sheet on phones that never covers the stage).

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
import { type Occluder, type SightLevel, sightline } from "@/engine/sightline";
import type { BlockConfig, Seat, VenueConfig } from "@/engine/types";
import type { LightMode } from "@/theme";
import Audience from "./Audience";
import { BlockLabelButtons, createLabelStore, LabelTracker, labelOrder } from "./BlockLabels";
import CameraRig from "./CameraRig";
import DebugProbe from "./DebugProbe";
import MaskProbe from "./MaskProbe";
import EndBlocks from "./EndBlocks";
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

/** "top" is a development view (?view=top), not offered in the UI. */
type View = "overview" | "block" | "seat" | "top";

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

export default function SeatScene({ venue, seats }: Props) {
  const [view, setView] = useState<View>("overview");
  const [blockId, setBlockId] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [light, setLight] = useState<LightMode>("evening");
  const [quality, setQuality] = useState<Quality>("high");
  const [cuts, setCuts] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(0);
  const [crowd, setCrowd] = useState<AudienceMode>("full");
  const [finderOpen, setFinderOpen] = useState(false);
  const finderButton = useRef<HTMLButtonElement>(null);
  const labelStore = useRef(createLabelStore());
  const labelBlocks = useMemo(() => labelOrder(venue), [venue]);
  const seat = view === "seat" && selected !== null ? seats[selected] : null;
  const block = blockId ? (venue.blocks.find((b) => b.id === blockId) ?? null) : null;
  const q = QUALITY[quality];

  // Deep link: ?seat=<blockId>:<row>:<number>, ?view=top|overview and
  // ?light=day|evening, read once on mount (the page itself is static).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const link = parseSeatLink(params.get("seat"), seats);
    const linkedView = params.get("view");
    const linkedLight = params.get("light");
    const linkedCrowd = (Object.keys(CROWD_PARAM) as AudienceMode[]).find((m) => CROWD_PARAM[m] === params.get("crowd"));
    // Syncing from the URL (an external system) once on mount.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (link !== null) {
      setSelected(link);
      setBlockId(seats[link].blockId);
      setView("seat");
    } else if (linkedView === "top" || linkedView === "overview") {
      setView(linkedView);
    }
    if (linkedLight === "day" || linkedLight === "evening") setLight(linkedLight);
    if (linkedCrowd) setCrowd(linkedCrowd);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [seats]);

  // Keep ?seat= in the address bar in step with the selected seat, so the
  // address (and "Paylaş") always points at what is on screen.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (seat) url.searchParams.set("seat", seatLink(seat));
    else url.searchParams.delete("seat");
    if (crowd !== "full") url.searchParams.set("crowd", CROWD_PARAM[crowd]);
    else url.searchParams.delete("crowd");
    window.history.replaceState(null, "", url);
  }, [seat, crowd]);

  // Clicks on seats move the flow forward: overview → block → seat.
  const onSeatClick = useCallback(
    (index: number) => {
      const s = seats[index];
      if (view === "seat" || (view === "block" && s.blockId === blockId)) {
        setSelected(index);
        setBlockId(s.blockId);
        setView("seat");
      } else {
        setBlockId(s.blockId);
        setView("block");
      }
    },
    [seats, view, blockId],
  );
  const onCut = useCallback(() => setCuts((n) => n + 1), []);

  const toOverview = () => {
    setView("overview");
    setBlockId(null);
  };
  const toBlock = () => setView("block");
  const pickBlock = useCallback((id: string) => {
    setBlockId(id);
    setView("block");
  }, []);
  const closeFinder = useCallback(() => {
    setFinderOpen(false);
    // Return focus to the button that opened the panel.
    requestAnimationFrame(() => finderButton.current?.focus());
  }, []);
  const findSeat = (b: string, row: number, number: number) => {
    const i = seats.findIndex((x) => x.blockId === b && x.row === row && x.number === number);
    if (i === -1) return;
    setFinderOpen(false);
    setSelected(i);
    setBlockId(b);
    setView("seat");
  };
  const labelsOn = (view === "overview" || view === "top") && !finderOpen;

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
  const onArrive = useCallback(() => setArrived(targetRef.current), []);
  const nearCenters = useMemo(() => [...new Set([arrived, target].filter((n): n is number => n !== null))], [arrived, target]);

  // On phones the breadcrumb scrolls sideways: keep its last (current) item in view.
  const crumbs = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = crumbs.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [view, blockId, seat]);

  const isSample = venue.dataStatus === "sample";
  const hint = view === "overview" ? "Bir bloğa dokun, yaklaşalım." : view === "block" ? "Şimdi koltuğunu seç." : null;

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
        />
        <Audience seats={seats} viewerIndex={seat ? selected : null} mode={crowd} nearCenters={nearCenters} lowDetail={quality === "low"} />
        <LabelTracker blocks={labelBlocks} store={labelStore} enabled={labelsOn} />
        <ViewCamera venue={venue} view={view} block={block} seat={seat} onCut={onCut} onArrive={onArrive} sheetHeight={seat ? sheetHeight : 0} />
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
        <DebugProbe quality={quality} />
        <MaskProbe venue={venue} seats={seats} />
      </Canvas>

      {cuts > 0 && <div key={cuts} className={styles.cut} aria-hidden="true" />}

      <BlockLabelButtons blocks={labelBlocks} store={labelStore} visible={labelsOn} name={blockName} onPick={pickBlock} />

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

        <div className={styles.light} role="group" aria-label="Işık">
          <button type="button" aria-pressed={light === "evening"} onClick={() => setLight("evening")}>
            Akşam
          </button>
          <button type="button" aria-pressed={light === "day"} onClick={() => setLight("day")}>
            Gündüz
          </button>
        </div>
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

      {seat && (
        <SeatCard
          key={seatLink(seat)}
          venue={venue}
          seats={seats}
          index={selected!}
          isSample={isSample}
          crowd={crowd}
          onCrowd={setCrowd}
          onAnother={toBlock}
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
  onAnother: () => void;
  /** Reports the card height on phones (0 on wide screens) to shift the 3D view. */
  onHeight: (px: number) => void;
}

/** The selected seat: painted row and seat numbers, distance, angle, actions. */
function SeatCard({ venue, seats, index, isSample, crowd, onCrowd, onAnother, onHeight }: CardProps) {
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

      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={onAnother}>
          Başka koltuk
        </button>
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
  onCut,
  onArrive,
  sheetHeight,
}: {
  venue: VenueConfig;
  view: View;
  block: BlockConfig | null;
  seat: Seat | null;
  onCut: () => void;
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

  // Shift the picture up while a bottom sheet covers the lower part.
  useFrame(({ camera, size }) => {
    const cam = camera as THREE.PerspectiveCamera;
    const want = sheetHeight > 0 ? sheetHeight / 2 : 0;
    const has = cam.view?.enabled ? cam.view.offsetY : 0;
    if (Math.abs(want - has) < 0.5 && (want > 0) === Boolean(cam.view?.enabled)) return;
    // A positive y offset moves the view window down, i.e. the picture up.
    if (want > 0) cam.setViewOffset(size.width, size.height, 0, want, size.width, size.height);
    else cam.clearViewOffset();
  });

  return <CameraRig pose={pose} mode={mode === "seat" ? "seat" : "orbit"} heightAt={heightAt} ceilingAt={ceilingAt} onCut={onCut} onArrive={onArrive} />;
}

/** "L" → "L blok", "C Sağ" → "C Sağ blok"; word labels ("Loca Önü", "Protokol") stay as they are. */
function blockName(block: BlockConfig): string {
  return block.label.length <= 2 || /^C (Sağ|Sol)$/.test(block.label) ? `${block.label} blok` : block.label;
}

function seatLink(s: Seat): string {
  return `${s.blockId}:${s.row}:${s.number}`;
}

/** Index of the seat named by "<blockId>:<row>:<number>", or null. */
function parseSeatLink(value: string | null, seats: Seat[]): number | null {
  if (!value) return null;
  const [blockId, row, number] = value.split(":");
  const i = seats.findIndex((s) => s.blockId === blockId && s.row === Number(row) && s.number === Number(number));
  return i === -1 ? null : i;
}
