"use client";

// The audience of a venue: tells the people module (people/SeatedPeople) who
// sits on which seat and which seats the viewer is at. The parent picks the
// near centers so the switch to detailed people never happens in view: the old
// and new seat stay detailed during a camera move, and the old one is dropped
// only after arrival (see SeatScene).

import { useMemo } from "react";
import { type Person, personAt, placementOf } from "@/engine/audience";
import { assignVersions } from "@/engine/people/variety";
import type { Seat } from "@/engine/types";
import type { LightMode } from "@/theme";
import SeatedPeople, { HAIR_VERSIONS, type SeatedPerson } from "./people/SeatedPeople";
import type { Quality } from "./quality";

/** People within this horizontal distance of a near center seat are detailed, m (about 4 rows). */
export const NEAR_RADIUS = 3.2;

/** Whether seat `seatIndex` is within `radius` meters of a near center. */
export function isNearSeat(seats: Seat[], centers: number[], seatIndex: number, radius: number = NEAR_RADIUS): boolean {
  const s = seats[seatIndex].position;
  return centers.some((ci) => {
    const c = seats[ci].position;
    return Math.hypot(s[0] - c[0], s[2] - c[2]) <= radius;
  });
}

const seatedPeople = new WeakMap<Person, { versions: ReturnType<typeof assignVersions>; person: SeatedPerson }>();
/**
 * What the people module needs to know about a person. One object per person as
 * long as the seats stay: thousands of people are the same after a seat change,
 * and SeatedPeople keeps their matrices.
 */
function seatedPerson(look: Person, seats: Seat[], versions: ReturnType<typeof assignVersions>): SeatedPerson {
  const known = seatedPeople.get(look);
  if (known?.versions === versions) return known.person;
  const person = { id: look.seatIndex, look, place: placementOf(seats[look.seatIndex], look), version: versions[look.seatIndex] };
  seatedPeople.set(look, { versions, person });
  return person;
}

interface Props {
  seats: Seat[];
  /** Seated people (engine/audience.ts audienceFor; computed by the parent, which also uses them for click targets). */
  people: Person[];
  /** Seats whose surroundings are drawn in detail (see SeatScene for the timing). */
  nearCenters: number[];
  quality: Quality;
  /** Radius of the mid level, m (0 = none). */
  midRadius: number;
  mode: LightMode;
  detailed: boolean;
  buffered: boolean;
  animate: boolean;
}

export default function Audience({ seats, people, nearCenters, midRadius, ...rest }: Props) {
  // For all seats, so nobody changes when the viewer moves to another one.
  const versions = useMemo(
    () =>
      assignVersions(
        seats.map((s) => [s.position[0], s.position[2]] as const),
        seats.map((s, i) => personAt(s, i).hairStyle),
        HAIR_VERSIONS,
      ),
    [seats],
  );
  const seated = useMemo(() => people.map((look) => seatedPerson(look, seats, versions)), [people, seats, versions]);
  const focus = useMemo(() => nearCenters.map((i) => seats[i].position), [nearCenters, seats]);
  const radius = useMemo(() => ({ near: NEAR_RADIUS, mid: midRadius }), [midRadius]);
  return <SeatedPeople people={seated} focus={focus} radius={radius} {...rest} />;
}
