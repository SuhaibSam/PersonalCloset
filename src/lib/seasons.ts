// Seasonal storage: pieces put away for the season ("In storage") stay in your closet with a
// badge, but outfit ideas skip them. When the season changes, HangTag offers to bring out what's
// now in season, and to put away what's out of season.

import type { Item } from "./types.ts";

export type Season = "spring" | "summer" | "autumn" | "winter";
const NORTH: Season[] = ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"];
const FLIP: Record<Season, Season> = { winter: "summer", summer: "winter", spring: "autumn", autumn: "spring" };

/** Southern hemisphere time zones (seasons are the other way round). */
const SOUTH = /^(Australia|Antarctica)\/|^Pacific\/(Auckland|Chatham|Fiji|Tongatapu|Noumea)|^America\/(Argentina|Santiago|Sao_Paulo|Montevideo|Asuncion|La_Paz|Lima)|^Africa\/(Johannesburg|Maputo|Harare|Windhoek|Gaborone|Maseru|Mbabane|Lusaka)|^Indian\/(Mauritius|Reunion)/;

export function seasonNow(date = new Date(), tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "") {
  const s = NORTH[date.getMonth()];
  return SOUTH.test(tz ?? "") ? FLIP[s] : s;
}

export const stored = (i: Pick<Item, "stored_at">) => Boolean(i.stored_at);

/** Ready to wear: not in the wash, not in storage, not on its way out. */
/** Free to wear now: not in storage, the wash or being fixed, and not on its way out. */
export const available = (i: Pick<Item, "stored_at" | "in_wash_since" | "leaving" | "repair_since">) => !i.stored_at && !i.in_wash_since && !i.leaving && !i.repair_since;

/** What to do at the change of season: bring out what's in season; put away what only suits other seasons. */
export function seasonChange(items: Item[], season = seasonNow()) {
  const bringOut = items.filter((i) => i.stored_at && i.seasons.includes(season));
  const putAway = items.filter((i) => !i.stored_at && !i.leaving && i.seasons.length > 0 && i.seasons.length < 4 && !i.seasons.includes(season)
    && !i.seasons.includes(next(season)));
  return { season, bringOut, putAway };
}
const ORDER: Season[] = ["spring", "summer", "autumn", "winter"];
const next = (s: Season) => ORDER[(ORDER.indexOf(s) + 1) % 4];
