// Kinds of places that are planned but not there yet: the "Yakında" row of the
// homepage, in this order. When one goes live, remove its line here and its
// drawing in UpcomingDrawing.tsx (the compiler points to it).

export const UPCOMING = [
  { kind: "train", label: "Tren" },
  { kind: "concert-hall", label: "Konser salonu" },
  { kind: "cinema", label: "Sinema" },
  { kind: "stadium", label: "Stadyum" },
  { kind: "bus", label: "Otobüs" },
] as const;

export type UpcomingKind = (typeof UPCOMING)[number]["kind"];
