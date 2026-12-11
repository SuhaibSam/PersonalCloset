// How a dupatta is worn in HangTag's Look: over both shoulders, a small V at the front of
// the neck, both ends falling down the back. Used by the redraw, the design studio and the Look.

/** Long scarves worn draped on the shoulders (not wrapped round the neck like a winter scarf). */
export const DUPATTA = /\b(dupattas?|chunn?is?|chunris?|odhnis?|orhnis?|shawls?|stoles?|pashminas?)\b/i;

/** The picture the AI draws, with fixed framing so every dupatta lines up on the mannequin. */
export function dupattaWorn(wearer: string) {
  return `Show it as an invisible-mannequin (ghost mannequin) product photo: the dupatta worn by an invisible ${wearer} body, front view, draped the classic way over BOTH shoulders.
At the front it makes only a small, soft V just below the neck: it passes round the front of the neck, its lowest point in the centre about a quarter of the shoulder width below the shoulders, covering only the top of the chest. It does NOT hang down the front.
From the front of the neck the fabric goes over both shoulders and both long ends fall straight down the BACK, one behind each shoulder, no wider than the shoulders (like a stole worn behind, not a cape). As in any ghost-mannequin photo the invisible body is see-through, so the two ends are seen hanging straight down behind the body to about knee length.
Smooth, even drape so the full colour, pattern, texture and borders (embroidery, lace, tassels, fringe) are clearly visible. No body, skin, hair, head or mannequin visible, no pins, no other clothes.
Framing (always the same, so every dupatta lines up): the invisible wearer faces the camera squarely, centred; the two shoulders, where the fabric bends over them, are level and span about 40% of the image width, about one sixth from the top edge; the ends reach close to the bottom edge.`;
}
