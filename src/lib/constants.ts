export const CATEGORIES = [
  { id: "top", label: "Tops" },
  { id: "bottom", label: "Bottoms" },
  { id: "dress", label: "Dresses" },
  { id: "outerwear", label: "Outerwear" },
  { id: "shoes", label: "Shoes" },
  { id: "bag", label: "Bags & wallets" },
  { id: "jewelry", label: "Jewellery & watches" },
  { id: "accessory", label: "Accessories" },
  { id: "other", label: "Other" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

export const categoryLabel = (id: string) =>
  CATEGORIES.find((c) => c.id === id)?.label ?? "Other";

export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;

export const FORMALITY = ["casual", "smart casual", "formal", "sport", "lounge"] as const;

/** Text prompts for the zero-shot detector → our category. */
export const DETECTION_LABELS: Record<string, CategoryId> = {
  "t-shirt": "top",
  shirt: "top",
  blouse: "top",
  sweater: "top",
  hoodie: "top",
  "tank top": "top",
  jacket: "outerwear",
  coat: "outerwear",
  blazer: "outerwear",
  jeans: "bottom",
  trousers: "bottom",
  shorts: "bottom",
  skirt: "bottom",
  dress: "dress",
  sneakers: "shoes",
  boots: "shoes",
  "high heels": "shoes",
  sandals: "shoes",
  handbag: "bag",
  backpack: "bag",
  hat: "accessory",
  cap: "accessory",
  scarf: "accessory",
  belt: "accessory",
  sunglasses: "accessory",
  watch: "jewelry",
  wallet: "bag",
  bracelet: "jewelry",
  bangle: "jewelry",
  ring: "jewelry",
  necklace: "jewelry",
  earrings: "jewelry",
  tie: "accessory",
};

/** Fashionpedia detector classes → our name + category (garment parts like "sleeve" are ignored). */
export const FASHION_LABELS: Record<string, { name: string; category: CategoryId }> = {
  "shirt, blouse": { name: "shirt", category: "top" },
  "top, t-shirt, sweatshirt": { name: "top", category: "top" },
  sweater: { name: "sweater", category: "top" },
  cardigan: { name: "cardigan", category: "top" },
  jacket: { name: "jacket", category: "outerwear" },
  vest: { name: "vest", category: "top" },
  pants: { name: "pants", category: "bottom" },
  shorts: { name: "shorts", category: "bottom" },
  skirt: { name: "skirt", category: "bottom" },
  coat: { name: "coat", category: "outerwear" },
  dress: { name: "dress", category: "dress" },
  jumpsuit: { name: "jumpsuit", category: "dress" },
  cape: { name: "cape", category: "outerwear" },
  glasses: { name: "glasses", category: "accessory" },
  hat: { name: "hat", category: "accessory" },
  "headband, head covering, hair accessory": { name: "headband", category: "accessory" },
  tie: { name: "tie", category: "accessory" },
  glove: { name: "gloves", category: "accessory" },
  watch: { name: "watch", category: "jewelry" },
  belt: { name: "belt", category: "accessory" },
  "leg warmer": { name: "leg warmers", category: "accessory" },
  "tights, stockings": { name: "tights", category: "accessory" },
  sock: { name: "socks", category: "accessory" },
  shoe: { name: "shoes", category: "shoes" },
  "bag, wallet": { name: "bag", category: "bag" },
  scarf: { name: "scarf", category: "accessory" },
  umbrella: { name: "umbrella", category: "accessory" },
};

/** Labels from the "worn" clothes segmentation model → our category + name. */
export const SEGMENT_LABELS: Record<string, { category: CategoryId; name: string }> = {
  Hat: { category: "accessory", name: "hat" },
  Sunglasses: { category: "accessory", name: "sunglasses" },
  "Upper-clothes": { category: "top", name: "top" },
  Skirt: { category: "bottom", name: "skirt" },
  Pants: { category: "bottom", name: "pants" },
  Dress: { category: "dress", name: "dress" },
  Belt: { category: "accessory", name: "belt" },
  "Left-shoe": { category: "shoes", name: "shoes" },
  "Right-shoe": { category: "shoes", name: "shoes" },
  Bag: { category: "bag", name: "bag" },
  Scarf: { category: "accessory", name: "scarf" },
};

/** In-browser AI models (downloaded once, then cached by the browser). */
export const MODELS = {
  detector: "onnx-community/yolos-fashionpedia-ONNX",
  background: "onnx-community/ISNet-ONNX",
  clothes: "Xenova/segformer_b2_clothes",
  classifier: "Xenova/clip-vit-base-patch32",
};

export const TRANSFORMERS_CDN =
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";

export const BUCKET = "wardrobe";
