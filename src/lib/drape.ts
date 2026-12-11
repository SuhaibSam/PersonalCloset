// How a dupatta is worn in HangTag's Look: over both shoulders, a small V at the front of
// the neck, both ends falling down the back. Used by the redraw, the design studio and the Look.

/** Long scarves worn draped on the shoulders (not wrapped round the neck like a winter scarf). */
export const DUPATTA = /\b(dupattas?|chunn?is?|chunris?|odhnis?|orhnis?|shawls?|stoles?|pashminas?)\b/i;

/** The picture the AI draws, with fixed framing so every dupatta lines up on the mannequin. */
export function dupattaWorn(wearer: string) {
  return `Show it as an invisible-mannequin (ghost mannequin) product photo: the dupatta worn by an invisible ${wearer} body, front view, draped the classic way over BOTH shoulders.
THE FRONT IS ONLY A SMALL V. Across the front of the neck the dupatta is folded lengthwise into a narrow band, about a hand's width wide, lying flat and smooth from one shoulder to the other in a shallow V, like a wide necklace. The lowest point of the V is in the centre, only about a quarter of the shoulder width below the shoulders (above the armpits). Below that band there is NO fabric in front: no cowl, no swag, no loops, no folds hanging over the chest or stomach, nothing draped across the front like a shawl.
From the band the fabric goes over both shoulders and both long ends fall straight down the BACK, one behind each shoulder, no wider than the shoulders (like a stole worn behind, not a cape). As in any ghost-mannequin photo the invisible body is see-through, so below the V you see straight through to the two ends hanging down behind the body to about knee length.
THE TWO ENDS ARE TWO SEPARATE NARROW STRIPS, one hanging straight down from each shoulder, with only plain background between them: no fabric spanning across the back between the ends, no wide sheet behind, and no body-shaped gap or outline anywhere.
Smooth, even drape so the full colour, pattern, texture and borders (embroidery, lace, tassels, fringe) are clearly visible on the two ends. No body, skin, hair, head or mannequin visible, no pins, no other clothes.
Framing (always the same, so every dupatta lines up): the invisible wearer faces the camera squarely, centred; the two shoulders, where the fabric bends over them, are level and span about 40% of the image width, about one sixth from the top edge; the ends reach close to the bottom edge.
Before finishing, check: the front is only the narrow V band ending above the armpits, with no fabric hanging in front below it, and below the V there are just two separate strips with plain background between them.`;
}

// ── Hijab, dupatta or scarf: the piece's name decides how it's drawn and worn ──

export type DrapeKind = "hijab" | "dupatta" | "scarf";

const HIJAB_WORDS = /\b(hijabs?|hijaab|head ?scarf|shaylas?|khimars?|underscarf|al-?amira|turbans?)\b/i;
const SCARF_WORDS = /\b(scarf|scarves|bandanas?|neckerchiefs?|snoods?|mufflers?)\b/i;

/** Which of the three a piece is, from its name, or null if it's none of them. */
export function drapeKind(name: string): DrapeKind | null {
  if (HIJAB_WORDS.test(name)) return "hijab";
  if (DUPATTA.test(name)) return "dupatta";
  if (SCARF_WORDS.test(name)) return "scarf";
  return null;
}

// the words that name the kind (turbans keep their own word: "turban" isn't swapped)
const KIND_WORDS = /\b(hijabs?|hijaab|head ?scarf|shaylas?|khimars?|underscarf|dupattas?|chunn?is?|chunris?|odhnis?|orhnis?|shawls?|stoles?|pashminas?|scarf|scarves|bandanas?|neckerchiefs?|mufflers?)\b/gi;

/** The name with its kind word swapped ("Pink chiffon scarf" → "Pink chiffon hijab"), or the word added. */
export function withDrapeKind(name: string, kind: DrapeKind): string {
  let done = false;
  const out = name.replace(KIND_WORDS, (m) => {
    if (done) return "";
    done = true;
    return /^[A-Z]/.test(m) ? kind[0].toUpperCase() + kind.slice(1) : kind;
  }).replace(/\s{2,}/g, " ").trim();
  return done ? out : `${name.trim()} ${kind}`.trim();
}
