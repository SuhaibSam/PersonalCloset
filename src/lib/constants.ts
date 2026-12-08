export const CATEGORIES = [
  { id: "top", label: "Tops" },
  { id: "bottom", label: "Bottoms" },
  { id: "dress", label: "Dresses" },
  { id: "outerwear", label: "Outerwear" },
  { id: "shoes", label: "Shoes" },
  { id: "bag", label: "Bags" },
  { id: "accessory", label: "Accessories" },
  { id: "other", label: "Other" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

export const categoryLabel = (id: string) =>
  CATEGORIES.find((c) => c.id === id)?.label ?? "Other";

export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;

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
  watch: "accessory",
  tie: "accessory",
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
  detector: "Xenova/owlvit-base-patch32",
  background: "onnx-community/ISNet-ONNX",
  clothes: "Xenova/segformer_b2_clothes",
  classifier: "Xenova/clip-vit-base-patch32",
};

export const TRANSFORMERS_CDN =
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";

export const BUCKET = "wardrobe";
