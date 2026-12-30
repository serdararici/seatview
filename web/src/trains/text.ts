// Turkish wording for train data, shared by the plan, the card and labels.

import { atTable, nearby, type NearbyKind, ride, seatName } from "@/engine/trains/seats";
import type { CarKind, DrawingSide, SeatClass, TrainCar, TrainSeat, WindowState, WindowStatus } from "@/engine/trains/types";

export const TICKET_SITE = { label: "ebilet.tcddtasimacilik.gov.tr", href: "https://ebilet.tcddtasimacilik.gov.tr" };

export const KIND_LABEL: Record<CarKind, string> = { business: "Business", mixed: "Loca ve ekonomi", economy: "Ekonomi", cafe: "Kafeterya" };
export const CLASS_LABEL: Record<SeatClass, string> = { business: "Business", loca: "Loca (4 kişilik bölme)", economy: "Ekonomi" };
export const WINDOW_LABEL: Record<WindowState, string> = { clear: "Cam tam", partial: "Camın bir kısmı duvar", wall: "Duvar", drawn: "Çizimde pencere var", unknown: "Bilmiyoruz" };
const SOURCE_LABEL: Record<WindowStatus, string> = { reported: " (yolcu bildirimi, doğrulanmadı)", verified: " (trende kontrol edildi)", drawing: ", trende doğrulanmadı", unknown: "" };
const NEARBY_LABEL: Record<NearbyKind, string> = { wc: "WC", luggage: "Bagaj", door: "Kapı" };
export const RIDE_LABEL = { forward: "Düz gidiş", backward: "Ters gidiş" } as const;

/** Window state in plain words, always with its source. */
export function windowText(s: TrainSeat): string {
  return WINDOW_LABEL[s.window] + SOURCE_LABEL[s.windowStatus];
}

/** The window in a few words for the slim card: for a seat at the window, for its neighbor at the corridor. */
const WINDOW_SHORT: Record<WindowState, [string, string]> = {
  clear: ["Camı tam", "Sıranın camı tam"],
  partial: ["Camın bir kısmı duvar", "Sıranın camının bir kısmı duvar"],
  wall: ["Yanı duvar", "Sıranın yanı duvar"],
  drawn: ["Çizimde pencere var", "Çizimde pencere var"],
  unknown: ["Camı bilmiyoruz", "Sıranın camını bilmiyoruz"],
};
const SOURCE_SHORT: Record<WindowStatus, string> = { reported: ", doğrulanmadı", verified: "", drawing: ", trende doğrulanmadı", unknown: "" };

export function windowShort(s: TrainSeat): string {
  return WINDOW_SHORT[s.window][s.position === "window" ? 0 : 1] + SOURCE_SHORT[s.windowStatus];
}

export function positionText(s: TrainSeat): string {
  return s.position === "window" ? "Cam tarafı" : "Koridor tarafı";
}

export function nearbyText(car: TrainCar, s: TrainSeat): string {
  const list = nearby(car, s).map((k) => NEARBY_LABEL[k]);
  return list.length ? list.join(", ") : "WC, bagaj ve kapı uzakta";
}

/** Everything the drawing shows about a seat, as one line for screen readers. */
export function seatLabel(car: TrainCar, s: TrainSeat, side: DrawingSide | null): string {
  const r = ride(s, side);
  return [
    seatName(s),
    s.class === "loca" ? "loca" : null,
    positionText(s).toLocaleLowerCase("tr"),
    `${s.position === "window" ? "cam" : "sıranın camı"}: ${WINDOW_LABEL[s.window].toLocaleLowerCase("tr")}${s.windowStatus === "drawing" ? SOURCE_LABEL.drawing : ""}`,
    r && RIDE_LABEL[r].toLocaleLowerCase("tr"),
    atTable(car, s) ? "masada" : null,
  ]
    .filter(Boolean)
    .join(", ");
}
