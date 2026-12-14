// A colour's name → the colour itself, for the little colour dots. The name is what people read
// and edit ("black"), so the dot follows it; the colour measured from the photo (color_hex) is
// only used when the name isn't a colour we know. Knows fashion names (navy, mustard, rose gold,
// off-white…), every colour name the browser knows, "light"/"dark"/"pale"… in front, and two
// colours ("black and white", "navy/white") as a half-and-half dot.

const FASHION: Record<string, string> = {
  black: "#111111", white: "#ffffff", "off white": "#f4f1e8", offwhite: "#f4f1e8", ivory: "#fffff0", cream: "#f3e9d2",
  ecru: "#e8dcc2", beige: "#e3d3b5", nude: "#e3bc9a", sand: "#d8c39e", stone: "#c9bfae", taupe: "#8b7d70", khaki: "#b5a372",
  camel: "#c19a6b", tan: "#c8a27a", caramel: "#b9782f", mocha: "#7b5845", chocolate: "#5a3a26", brown: "#6b4226", coffee: "#6f4e37",
  grey: "#8a8f98", gray: "#8a8f98", charcoal: "#3a3d42", silver: "#c0c4cb", "gunmetal": "#53565c", graphite: "#45484d",
  navy: "#1f2a52", "navy blue": "#1f2a52", "royal blue": "#2a52be", cobalt: "#2b4fd8", "sky blue": "#87bfe8", "baby blue": "#a9cdf0",
  "powder blue": "#b6d0e2", denim: "#4a6a95", teal: "#1f7a7a", turquoise: "#33c3c0", aqua: "#5fd3d1", mint: "#a8dcc0",
  sage: "#a3b49a", olive: "#6b6b2f", "olive green": "#6b6b2f", khakigreen: "#7a7a4a", emerald: "#1f8a5a", "bottle green": "#1b4d3e",
  "forest green": "#2c5530", green: "#3f8f4f", lime: "#a6d13c", mustard: "#d1a72a", yellow: "#f1cf3a", lemon: "#f5e66b",
  gold: "#c9a443", "rose gold": "#d4a08f", champagne: "#efd9b4", bronze: "#a0703a", copper: "#b8693d", peach: "#f6b99a",
  coral: "#ef7f6a", orange: "#ec8a2f", rust: "#a8502a", terracotta: "#c0643f", red: "#c93a3a", scarlet: "#d1291f",
  burgundy: "#6d1f2f", maroon: "#6b1d26", wine: "#6a1f35", plum: "#6b3060", purple: "#6a3f9c", lilac: "#c3a6d8",
  lavender: "#bda6e0", mauve: "#b78ea8", violet: "#7a4fc2", magenta: "#c2307f", fuchsia: "#d63fa0", "hot pink": "#e9479a",
  pink: "#eba7bf", "baby pink": "#f6c8d6", blush: "#f0c6c3", "dusty pink": "#d4a2a8", "dusty rose": "#c98f96", rose: "#d4708a",
  "light pink": "#f5c7d3", blue: "#3466c2", "light blue": "#a8c8ec", "dark blue": "#1e3366", "dark green": "#1f4d2e",
  "light green": "#a9d8a0", "light grey": "#c9ccd2", "light gray": "#c9ccd2", "dark grey": "#4b4f56", "dark gray": "#4b4f56",
  "dark brown": "#4a2e1d", "light brown": "#a77c55",
};

/** Lighter or darker, for "pale blue", "deep red"… */
function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [16, 8, 0].map((s) => (n >> s) & 255).map((c) => Math.round(amount > 0 ? c + (255 - c) * amount : c * (1 + amount)));
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

let probe: CanvasRenderingContext2D | null = null;
/** A colour name the browser knows ("salmon", "rebeccapurple"…) as #rrggbb. */
function cssColour(word: string): string | null {
  if (typeof document === "undefined" || !/^[a-z]+$/.test(word)) return null;
  probe ??= document.createElement("canvas").getContext("2d");
  if (!probe) return null;
  probe.fillStyle = "#010203";
  probe.fillStyle = word;
  const v = String(probe.fillStyle);
  return v === "#010203" ? null : v.startsWith("#") ? v : null;
}

function one(name: string): string | null {
  const n = name.toLowerCase().replace(/[^a-z\s-]/g, " ").replace(/-/g, " ").replace(/\s+/g, " ").trim();
  if (!n) return null;
  if (FASHION[n]) return FASHION[n];
  const words = n.split(" ");
  const mod = { light: 0.45, pale: 0.55, pastel: 0.5, soft: 0.3, bright: 0.12, dark: -0.4, deep: -0.35, dusty: 0.2, muted: 0.15 } as Record<string, number>;
  if (words.length > 1 && mod[words[0]] !== undefined) {
    const base = one(words.slice(1).join(" "));
    if (base) return shade(base, mod[words[0]]);
  }
  // "mustard yellow", "emerald green": the specific word, not the plain colour after it
  const BASIC = new Set(["red", "orange", "yellow", "green", "blue", "purple", "pink", "brown", "grey", "gray", "white", "black"]);
  if (words.length > 1 && FASHION[words[0]] && BASIC.has(words[words.length - 1])) return FASHION[words[0]];
  // "metallic gold", "jet black", "navy blue with…": the last two words, then the last one
  for (const tail of [words.slice(-2).join(" "), words[words.length - 1]]) if (FASHION[tail]) return FASHION[tail];
  return cssColour(words[words.length - 1]) ?? cssColour(n.replace(/ /g, ""));
}

/** The colour(s) a name describes: 1 or 2 hex values, or null when it isn't a colour we know. */
export function coloursFromName(name: string | null | undefined): string[] | null {
  if (!name) return null;
  const parts = name.split(/\s*(?:\band\b|&|\/|,|\bwith\b)\s*/i).map((p) => p.trim()).filter(Boolean);
  const found = parts.map(one).filter((c): c is string => Boolean(c));
  return found.length ? found.slice(0, 2) : null;
}

/** What a colour dot shows: from the name if we know it, otherwise the colour from the photo. */
export function swatch(item: { color?: string | null; color_hex?: string | null }): string | null {
  const c = coloursFromName(item.color);
  if (c?.length === 2) return `linear-gradient(135deg, ${c[0]} 0 50%, ${c[1]} 50% 100%)`;
  return c?.[0] ?? item.color_hex ?? null;
}
