"use client";

// The selected seat. Compact first, so the 3D view stays free:
// - phones: a slim strip at the bottom (two lines). Tap or swipe up opens the
//   full card, swipe down or Esc closes it. The open card is at most half the
//   screen, so the stage stays in view above it.
// - wide screens: a compact card with "Detay" for the rest.
// It mounts closed for every seat. The audience switch comes first in the open
// card: its effect shows in the scene right away.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { AudienceMode } from "@/engine/audience";
import { seatViewInfo } from "@/engine/seatInfo";
import { type Occluder, type SightLevel, sightline } from "@/engine/sightline";
import type { Seat, VenueConfig } from "@/engine/types";
import { blockName, CROWD_PARAM } from "./labels";
import { seatLink } from "./navigation";
import styles from "./SeatScene.module.css";

/** Phones: the card is a bottom sheet (same breakpoint as the CSS). */
const SHEET_QUERY = "(max-width: 719px)";
/** Vertical finger travel (px) that opens or closes the sheet. */
const SWIPE_MIN = 24;

const CROWD_LABEL: Record<AudienceMode, string> = { empty: "Boş", full: "Dolu", tall: "Önümde uzun biri var" };
const SIGHT_LABEL: Record<SightLevel, string> = { clear: "Görüş açık", partial: "Görüş kısmen kapalı", restricted: "Görüş kısıtlı" };
const REASON_LABEL: Record<Occluder, string> = {
  person: "öndeki seyirciler",
  tallPerson: "öndeki uzun seyirci",
  column: "sahne direği",
  roof: "sahne çatısı",
  screen: "LED ekran",
  booth: "teknik kabin",
  wall: "duvar ve çit",
};

function useSheet(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const m = window.matchMedia(SHEET_QUERY);
      m.addEventListener("change", notify);
      return () => m.removeEventListener("change", notify);
    },
    () => window.matchMedia(SHEET_QUERY).matches,
    () => false,
  );
}

interface Props {
  venue: VenueConfig;
  seats: Seat[];
  index: number;
  crowd: AudienceMode;
  onCrowd: (m: AudienceMode) => void;
  /** Reports the card height on phones (0 on wide screens) to shift the 3D view. */
  onHeight: (px: number) => void;
}

export default function SeatCard({ venue, seats, index, crowd, onCrowd, onHeight }: Props) {
  const ref = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const sheet = useSheet();
  const [open, setOpen] = useState(false);
  const [shared, setShared] = useState<"idle" | "copied" | "failed">("idle");
  const seat = seats[index];
  const info = seatViewInfo(venue, seat);
  // Sight line for this seat and audience (84 weighted rays; a few ms).
  const sight = useMemo(() => sightline(venue, seats, index, crowd), [venue, seats, index, crowd]);
  const block = venue.blocks.find((b) => b.id === seat.blockId)!;
  const distance = `${Math.round(info.distance)} m`;

  // Measure the sheet so the 3D view can keep the stage above it.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const report = () => onHeight(sheet ? el.offsetHeight : 0);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => {
      ro.disconnect();
      onHeight(0);
    };
  }, [onHeight, sheet]);

  // Esc closes the open card first; the scene's own Esc (one step back) skips a handled event.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open]);

  // Swipe on the sheet. A swipe down inside the body only closes it from its
  // scroll top (otherwise the finger is scrolling the text).
  const swipe = useRef<{ y: number; atTop: boolean } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const inBody = body.current?.contains(e.target as Node) ?? false;
    swipe.current = { y: e.touches[0].clientY, atTop: !inBody || (body.current?.scrollTop ?? 0) <= 0 };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || !sheet) return;
    const dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dy) < SWIPE_MIN) return;
    if (dy < 0 && !open) setOpen(true);
    else if (dy > 0 && open && s.atTop) setOpen(false);
  };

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

  const crowdSwitch = (
    <div className={styles.crowd} role="group" aria-label="Seyirci">
      {(Object.keys(CROWD_LABEL) as AudienceMode[]).map((m) => (
        <button key={m} type="button" aria-pressed={crowd === m} onClick={() => onCrowd(m)}>
          {CROWD_LABEL[m]}
        </button>
      ))}
    </div>
  );

  const summary = (
    <span>
      {distance} · <span className={styles[`sight_${sight.level}`]}>{SIGHT_LABEL[sight.level]}</span>
    </span>
  );

  const details = (
    <>
      <p className={styles.sight}>
        Sahnenin yaklaşık %{Math.round(sight.visible * 100)} kadarı görünüyor.
        {/* A reason only when the view is not clear. */}
        {sight.mainReason && sight.level !== "clear" && ` Görüşü en çok kapatan: ${REASON_LABEL[sight.mainReason]}.`}
      </p>
      <dl className={styles.facts}>
        <div>
          <dt>Sahneye uzaklık</dt>
          <dd>{distance}</dd>
        </div>
        <div>
          <dt>Bakış açısı</dt>
          <dd>
            {info.facing === "front" ? "Karşıdan" : "Yandan"} <span className={styles.deg}>{Math.round(info.angleDeg)}°</span>
          </dd>
        </div>
      </dl>
      {venue.dataStatus === "sample" && <p className={styles.status}>Mekân ölçüleri tahminidir, yerinde ölçülmedi.</p>}
      <button type="button" className={styles.primary} onClick={share}>
        Paylaş
      </button>
      <p className={styles.shareStatus} role="status">
        {shared === "copied" && "Bağlantı kopyalandı."}
        {shared === "failed" && "Kopyalanamadı; adres çubuğundaki bağlantıyı kullanabilirsin."}
      </p>
    </>
  );

  if (sheet) {
    return (
      <section ref={ref} className={styles.card} aria-labelledby="seat-title" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <h2 className={styles.stripHead}>
          <button type="button" className={styles.strip} aria-expanded={open} aria-controls="seat-details" onClick={() => setOpen(!open)}>
            <span id="seat-title" className={styles.stripSeat}>
              {blockName(block)} · {seat.row}. sıra · {seat.number} numara
            </span>
            <span className={styles.stripFacts}>
              {summary}
              <span className={styles.estimate}>Tahmini görünüm</span>
            </span>
            <Chevron up={!open} />
          </button>
        </h2>
        <div id="seat-details" ref={body} className={styles.cardBody} hidden={!open}>
          {crowdSwitch}
          {details}
        </div>
      </section>
    );
  }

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
          <span className={styles.num}>{seat.row}</span>
          <span className={styles.numLabel}>sıra</span>
        </div>
        <div>
          <span className={styles.num}>{seat.number}</span>
          <span className={styles.numLabel}>numara</span>
        </div>
      </div>

      {crowdSwitch}

      <div className={styles.compactFoot}>
        <p>{summary}</p>
        <button type="button" className={styles.detailOpen} aria-expanded={open} aria-controls="seat-details" onClick={() => setOpen(!open)}>
          Detay
          <Chevron up={!open} />
        </button>
      </div>

      <div id="seat-details" ref={body} className={styles.cardBody} hidden={!open}>
        {details}
        <p className={styles.dragHint}>Etrafına bakmak için sürükle ya da ok tuşlarını kullan.</p>
      </div>
    </section>
  );
}

/** Points to where the card will grow or shrink (decorative; aria-expanded carries the state). */
function Chevron({ up }: { up: boolean }) {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d={up ? "M4.5 12.5 10 7l5.5 5.5" : "M4.5 7.5 10 13l5.5-5.5"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}
