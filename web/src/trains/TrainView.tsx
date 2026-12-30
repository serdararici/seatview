"use client";

// The train page: two questions, then car tabs, filters, search and the plan.
// The address holds the whole state, so every view can be shared and reloaded.

import { useSearchParams } from "next/navigation";
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { type DirectionChoice, readTrainLink, type TrainLink, trainQuery } from "@/engine/trains/link";
import { findSeat, matches, parseSeatName, type SeatFilter, seatName } from "@/engine/trains/seats";
import type { DrawingSide, Train, WindowState } from "@/engine/trains/types";
import CarPlan, { seatId, WindowMark } from "./CarPlan";
import Questions from "./Questions";
import SeatDetails from "./SeatDetails";
import { KIND_LABEL, WINDOW_LABEL } from "./text";
import styles from "./TrainView.module.css";

const DIRECTIONS: [DirectionChoice, string][] = [
  ["left", "Solda"],
  ["right", "Sağda"],
  ["unknown", "Bilmiyorum"],
];
const FILTERS: [SeatFilter, string][] = [
  ["window", "Camı tam"],
  ["forward", "Düz gidiş"],
  ["table", "Masalı"],
  ["single", "Tekli koltuk"],
];
/** Order of the window states in the legend. */
const STATES: WindowState[] = ["clear", "partial", "wall", "drawn", "unknown"];

function writeLink(link: TrainLink, push: boolean) {
  const query = trainQuery(link);
  window.history[push ? "pushState" : "replaceState"](null, "", window.location.pathname + (query && `?${query}`));
}

export default function TrainView({ trains }: { trains: Train[] }) {
  const link = readTrainLink(useSearchParams());
  const counts = trains.map((t) => t.cars.length);
  const train = trains.find((t) => t.cars.length === link.train) ?? null;
  // A link to a car opens the plan even when it says nothing about the direction.
  const ready = train !== null && (link.direction !== null || link.car !== null);

  // Coming from the questions, the keyboard goes on at the plan.
  const plan = useRef<HTMLDivElement>(null);
  const answered = useRef(false);
  useEffect(() => {
    if (ready && answered.current) plan.current?.focus();
    answered.current = false;
  }, [ready]);

  if (!ready) {
    const answer = (patch: Partial<TrainLink>) => {
      const next = { ...link, train: train ? link.train : null, ...patch };
      const done = next.train !== null && next.direction !== null;
      answered.current = done;
      writeLink(done ? { ...next, car: 1, seat: null } : next, done);
    };
    return <Questions counts={counts} count={train ? link.train : null} direction={link.direction} onCount={(n) => answer({ train: n })} onDirection={(d) => answer({ direction: d })} />;
  }
  return (
    <div ref={plan} tabIndex={-1} className={styles.stage} role="region" aria-label="Vagon planı">
      <PlanStage key={train.id} train={train} counts={counts} link={link} />
    </div>
  );
}

function PlanStage({ train, counts, link }: { train: Train; counts: number[]; link: TrainLink }) {
  const id = useId();
  const [active, setActive] = useState<ReadonlySet<SeatFilter>>(new Set());
  /** Seat to scroll to and focus once it is drawn. */
  const [target, setTarget] = useState<{ id: string; focus: boolean } | null>(null);

  const car = train.cars[(link.car ?? 1) - 1] ?? train.cars[0];
  const seat = link.seat ? (findSeat(car, link.seat) ?? null) : null;
  const trainSide: DrawingSide | null = link.direction === "left" || link.direction === "right" ? link.direction : null;
  const seats = train.cars.flatMap((c) => c.seats);
  const hasWindows = seats.some((s) => s.window !== "unknown");
  const drawnCars = train.cars.filter((c) => c.seats.some((s) => s.window === "drawn")).map((c) => c.number);

  // Filters without an answer behind them are not offered, and do not count.
  const offered = FILTERS.filter(([f]) => (f === "window" ? hasWindows : f === "forward" ? trainSide !== null : true));
  const filters = new Set(offered.map(([f]) => f).filter((f) => active.has(f)));
  const matching = (c: typeof car) => c.seats.filter((s) => matches(c, s, filters, trainSide));
  const found = matching(car).length;

  const update = (patch: Partial<TrainLink>) => writeLink({ ...link, car: car.number, seat: seat && seatName(seat), ...patch }, false);
  const close = () => {
    if (seat) document.getElementById(seatId(seat))?.focus();
    update({ seat: null });
  };

  // A shared link or a search leads to the seat itself.
  const chosen = seat ? seatId(seat) : null;
  const first = useRef(true);
  useEffect(() => {
    if (!chosen) return;
    const el = document.getElementById(chosen);
    if (target?.id === chosen && target.focus) el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: first.current || target?.id === chosen ? "center" : "nearest" });
    first.current = false;
  }, [chosen, target]);

  const onTabKey = (e: KeyboardEvent) => {
    const last = train.cars.length;
    const to = { ArrowRight: (car.number % last) + 1, ArrowLeft: ((car.number - 2 + last) % last) + 1, Home: 1, End: last }[e.key];
    if (!to) return;
    e.preventDefault();
    update({ car: to, seat: null });
    document.getElementById(`${id}-tab-${to}`)?.focus();
  };

  return (
    <div
      className={styles.plan}
      data-seat={seat !== null}
      onKeyDown={(e) => {
        if (e.key === "Escape" && seat) close();
      }}
    >
      <div className={styles.settings}>
        <Choice label="Vagon sayısı" value={train.cars.length} options={counts.map((n) => [n, String(n)])} onChange={(n) => writeLink({ ...link, train: n, car: 1, seat: null }, false)} />
        <Choice label="TREN YÖNÜ yazısı" value={link.direction} options={DIRECTIONS} onChange={(d) => update({ direction: d })} />
        <Search
          train={train}
          current={car.number}
          missing={link.seat && !seat ? `${car.number}. vagonda ${link.seat} koltuğu yok.` : null}
          onFind={(n, name) => {
            setTarget({ id: `koltuk-${n}-${name}`, focus: true });
            update({ car: n, seat: name });
          }}
        />
      </div>

      {!hasWindows && (
        <p className={styles.notice}>{train.cars.length} vagonlu tren için hiç cam bilgimiz yok. {trainSide ? "Yönü, masaları" : "Masaları"} ve koltuğun yerini gösterebiliyoruz.</p>
      )}

      <div role="tablist" aria-label="Vagonlar" className={styles.tabs} style={{ gridTemplateColumns: `repeat(${train.cars.length}, 1fr)` }} onKeyDown={onTabKey}>
        {train.cars.map((c) => {
          const n = filters.size ? matching(c).length : null;
          return (
            <button
              key={c.number}
              id={`${id}-tab-${c.number}`}
              type="button"
              role="tab"
              aria-selected={c === car}
              aria-controls={`${id}-panel`}
              aria-label={`${c.number}. vagon, ${KIND_LABEL[c.kind]}${n === null ? "" : `, uyan koltuk: ${n}`}`}
              tabIndex={c === car ? 0 : -1}
              onClick={() => update({ car: c.number, seat: null })}
            >
              <span className={styles.tabNumber}>{c.number}</span>
              <span className={styles.tabKind}>{KIND_LABEL[c.kind]}</span>
              {n !== null && <span className={styles.tabCount}>{n}</span>}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${car.number}`} className={styles.panel}>
        <div className={styles.head}>
          <h2 className={styles.title}>
            {car.number}. vagon, {KIND_LABEL[car.kind].toLocaleLowerCase("tr")}
          </h2>
          <div role="group" aria-label="Filtreler" className={styles.filters}>
            {offered.map(([f, label]) => (
              <button
                key={f}
                type="button"
                aria-pressed={filters.has(f)}
                onClick={() => {
                  const next = new Set(active);
                  if (!next.delete(f)) next.add(f);
                  setActive(next);
                }}
              >
                {filters.has(f) && (
                  <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                    <path d="m4 10.500 4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.4" />
                  </svg>
                )}
                {label}
              </button>
            ))}
          </div>
          <p role="status" className={styles.found}>
            {filters.size > 0 && (found ? `Bu vagonda ${found} koltuk uyuyor.` : "Bu vagonda uyan koltuk yok. Vagonların altındaki sayılara bak.")}
          </p>
        </div>

        {car.seats.length > 0 && (
          <ul className={styles.legend} aria-label="İşaretler">
            {STATES.filter((w) => seats.some((s) => s.window === w)).map((w) => (
              <li key={w}>
                <WindowMark state={w} />
                {w === "unknown" ? "Camı bilmiyoruz" : WINDOW_LABEL[w]}
              </li>
            ))}
            <li>
              <span className={styles.backSample} aria-hidden="true" />
              Kalın kenar koltuğun arkası
            </li>
            <li>
              <span className={styles.tableSample} aria-hidden="true" />
              Masa
            </li>
          </ul>
        )}

        <div className={styles.drawing}>
          <p className={styles.turned}>Plan burada dik durur: bilet ekranının solu üstte, sağı altta.</p>
          {trainSide && (
            <p className={styles.heading} data-side={trainSide}>
              <svg viewBox="0 0 40 20" aria-hidden="true" focusable="false">
                <path d="M2 10h34m-8-7 8 7-8 7" fill="none" stroke="currentColor" strokeWidth="2.6" />
              </svg>
              Tren yönü
              <span className="sr-only">: bilet ekranının {trainSide === "left" ? "solu" : "sağı"}</span>
            </p>
          )}
          <CarPlan
            key={car.number}
            car={car}
            trainSide={trainSide}
            selected={seat && seatName(seat)}
            matching={filters.size ? new Set(matching(car).map(seatName)) : null}
            onSelect={(name) => update({ seat: name })}
          />
          {car.seats.length === 0 && <p className={styles.empty}>Bu vagonda koltuk yok.</p>}
        </div>

        <div className={styles.side}>
          {seat ? (
            <SeatDetails key={chosen} car={car} seat={seat} trainSide={trainSide} verified={train.dataStatus === "verified"} onClose={close} />
          ) : (
            car.seats.length > 0 && <p className={styles.hint}>Bilgilerini görmek için plandan bir koltuk seç.</p>
          )}
        </div>
      </div>

      <div className={styles.sources}>
        {train.windowSource && (
          <p>
            Cam bilgisi <a href={train.windowSource} target="_blank" rel="noopener noreferrer">yolcuların paylaştığı bir listeden<span className="sr-only"> (yeni sekmede açılır)</span></a> geliyor. Trende kontrol etmedik. Listede olmayan sıralar için
            “bilmiyoruz” yazıyoruz, duvar demiyoruz.
          </p>
        )}
        {drawnCars.length > 0 && <p>{drawnCars.join(" ve ")}. vagondaki localarda pencereyi bilet ekranının çiziminden aldık. Koltuğun yanına ne kadar cam düştüğünü bilmiyoruz.</p>}
        {trainSide && <p>Yönü bilet ekranındaki yazıya göre hesaplıyoruz. Trende kontrol etmedik.</p>}
      </div>
    </div>
  );
}

/** A small set of choices, one of them pressed. */
function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T | null; options: [T, string][]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={styles.choice}>
      <span id={id}>{label}</span>
      <div>
        {options.map(([v, text]) => (
          <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Car and seat straight from the ticket: 5 and 13A. */
function Search({ train, current, missing, onFind }: { train: Train; current: number; missing: string | null; onFind: (car: number, seat: string) => void }) {
  const id = useId();
  /** Car picked in the form; follows the open car until then. */
  const [picked, setPicked] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const number = picked ?? current;
  const message = error ?? missing;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const car = train.cars[number - 1];
    const name = parseSeatName(text);
    if (car.seats.length === 0) return setError(`${number}. vagon kafeterya, koltuk yok.`);
    if (!name) return setError("Koltuğu sıra ve harfle yaz, örneğin 13a.");
    if (car.features.some((f) => f.type === "wheelchair" && f.label === name)) return setError(`${name} tekerlekli sandalye yeri, koltuk değil.`);
    if (!findSeat(car, name)) return setError(`${number}. vagonda ${name} koltuğu yok.`);
    setError(null);
    setPicked(null);
    onFind(number, name);
  };

  return (
    <form className={styles.search} onSubmit={submit} noValidate>
      <label>
        <span>Vagon</span>
        <select
          value={number}
          onChange={(e) => {
            setPicked(Number(e.target.value));
            setError(null);
          }}
        >
          {train.cars.map((c) => (
            <option key={c.number}>{c.number}</option>
          ))}
        </select>
      </label>
      <label>
        <span>Koltuk (13a gibi)</span>
        <input
          type="text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={6}
          aria-invalid={message !== null}
          aria-describedby={`${id}-error`}
        />
      </label>
      <button type="submit">Koltuğu bul</button>
      <p id={`${id}-error`} role="alert" className={styles.error}>
        {message}
      </p>
    </form>
  );
}
