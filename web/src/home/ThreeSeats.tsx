"use client";

// "Aynı konser, üç koltuk": one large picture at a time. The seating plan next
// to it is the switch: each seat is where it really is, with what it looks at.
// The pictures lie side by side in a scroller, so swiping works by itself on
// phones and the keyboard reaches every seat; a mouse can drag it.

import Image from "next/image";
import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { SightLevel } from "@/engine/sightline";
import { IMAGE_SIZE } from "@/imageSizes";
import type { SeatPlan } from "./plan";
import styles from "./ThreeSeats.module.css";
import VenueLink from "./VenueLink";
import type { ComparedSeat } from "./venues";

const SIGHT: Record<SightLevel, string> = { clear: "Açık", partial: "Kısmen kapalı", restricted: "Kısıtlı" };

/** Mouse travel (px) after which a press is a drag, not a click. */
const DRAG_MIN = 6;

/** Width of one step of the track: a slide and the gap after it. */
function stepOf(el: HTMLElement): number {
  const [a, b] = el.children as HTMLCollectionOf<HTMLElement>;
  return b ? b.offsetLeft - a.offsetLeft : (a?.offsetWidth ?? 1);
}

function glideTo(el: HTMLElement, i: number) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollTo({ left: i * stepOf(el), behavior: still ? "instant" : "smooth" });
}

interface Props {
  slug: string;
  plan: SeatPlan;
  seats: ComparedSeat[];
  /** The heading of the section; above the plan on wide screens. */
  children: ReactNode;
}

export default function ThreeSeats({ slug, plan, seats, children }: Props) {
  const track = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);

  // The scroll position is the single source of which seat is shown.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const onScroll = () => setActive(Math.min(seats.length - 1, Math.max(0, Math.round(el.scrollLeft / stepOf(el)))));
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [seats.length]);

  // Mouse drag (touch scrolls by itself).
  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || !track.current) return;
    drag.current = { x: e.clientX, left: track.current.scrollLeft, moved: false };
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || !track.current) return;
      const dx = e.clientX - d.x;
      if (!d.moved && Math.abs(dx) < DRAG_MIN) return;
      d.moved = true;
      setDragging(true);
      track.current.scrollLeft = d.left - dx;
    };
    const up = (e: PointerEvent) => {
      const d = drag.current;
      const el = track.current;
      if (!d || !el) return;
      if (d.moved) {
        // A quarter of the width is enough to go on to the next seat.
        const share = (d.left - (e.clientX - d.x)) / stepOf(el);
        const from = Math.round(d.left / stepOf(el));
        const by = share - from;
        glideTo(el, Math.min(seats.length - 1, Math.max(0, from + (Math.abs(by) > 0.25 ? Math.sign(by) * Math.ceil(Math.abs(by) - 0.25) : 0))));
        // Snapping comes back once the glide has ended.
        setTimeout(() => setDragging(false), 500);
      }
      // The click that follows still has to know that this was a drag.
      setTimeout(() => (drag.current = null));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [seats.length]);

  const [x, y, w, h] = plan.box;
  const [sx, sy, sw, sh] = plan.stage;

  return (
    <div className={styles.compare}>
      <div className={styles.head}>{children}</div>
      <ul
        ref={track}
        className={styles.track}
        data-dragging={dragging}
        onPointerDown={onPointerDown}
        onDragStart={(e) => e.preventDefault()}
        onClickCapture={(e) => {
          if (drag.current?.moved) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {seats.map((s) => (
          <li key={s.link} className={styles.slide}>
            <div className={styles.picture}>
              <Image src={s.image} alt="" {...IMAGE_SIZE.landscape} sizes="(min-width: 1000px) 72vw, (min-width: 600px) 105vw, 190vw" draggable={false} />
              <p className={styles.estimate}>Tahmini görünüm</p>
            </div>
            <div className={styles.facts}>
              <h3 className={styles.name}>
                <span aria-hidden="true">
                  {s.block} {s.row}/{s.seat}
                </span>
                <span className="sr-only">
                  {s.block} blok, {s.row}. sıra, {s.seat} numara
                </span>
              </h3>
              <dl>
                <div>
                  <dt>Sahneye uzaklık</dt>
                  <dd>{Math.round(s.distance)} m</dd>
                </div>
                <div>
                  <dt>Bakış açısı</dt>
                  <dd>
                    {s.facing === "front" ? "Karşıdan" : "Yandan"}, {Math.round(s.angleDeg)}°
                  </dd>
                </div>
                <div>
                  <dt>Görüş</dt>
                  <dd>{SIGHT[s.sight]}</dd>
                </div>
                <div>
                  <dt>Görünen sahne</dt>
                  <dd>%{Math.round(s.visible * 100)}</dd>
                </div>
              </dl>
              {/* Covers the whole slide (see the CSS), so the picture opens the seat too. */}
              <VenueLink href={`/venue/${slug}?seat=${s.link}`} className={styles.open} draggable={false}>
                Bu koltuğa otur
                <span className="sr-only">
                  : {s.block} blok, {s.row}. sıra, {s.seat} numara
                </span>
              </VenueLink>
            </div>
          </li>
        ))}
      </ul>

      <div className={styles.plan} role="group" aria-label="Oturma planında koltuk seç">
        <svg viewBox={`${x} ${y} ${w} ${h}`} aria-hidden="true" focusable="false">
          {plan.blocks.map((b) => (
            <path key={b.id} d={b.d} className={styles.block} />
          ))}
          {seats[active] && <path d={seats[active].cone} className={styles.cone} />}
          <rect x={sx} y={sy} width={sw} height={sh} className={styles.stage} />
          <text x={sx + sw / 2} y={sy + sh / 2} className={styles.stageLabel}>
            Sahne
          </text>
        </svg>
        {seats.map((s, i) => (
          <button
            key={s.link}
            type="button"
            className={styles.seat}
            style={{ left: `${s.at[0] * 100}%`, top: `${s.at[1] * 100}%` }}
            aria-pressed={i === active}
            onClick={() => track.current && glideTo(track.current, i)}
          >
            <span className="sr-only">
              {s.block} blok, {s.row}. sıra, {s.seat} numara
            </span>
            <span className={styles.tag} aria-hidden="true">
              {s.block} {s.row}/{s.seat}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
