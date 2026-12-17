"use client";

import { swatch } from "@/lib/colourNames";
import Link from "next/link";
import type { Item } from "@/lib/types";

type Props = {
  item: Item;
  url?: string;
  href?: string;
  onClick?: () => void;
  selected?: boolean;
  compact?: boolean;
  /** Selection mode: show a tick box on the card. */
  selectable?: boolean;
};

export function GarmentCard({ item, url, href, onClick, selected, compact, selectable }: Props) {
  const body = (
    <>
      <div className={`stage relative aspect-square overflow-hidden rounded-xl ${selected ? "ring-2 ring-cobalt" : ""}`}>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={item.name} loading="lazy" className="garment h-full w-full object-contain p-3" />
        ) : (
          <div className="h-full w-full animate-pulse bg-chalk/60" />
        )}
        {item.favorite && <span className="absolute right-2 top-2 text-rose" aria-label="Favourite">♥</span>}
        {item.is_private && !selectable && <span className="absolute left-2 top-2 rounded-full bg-ink/80 px-2 py-0.5 text-[11px] text-on-ink">Only me</span>}
        {selectable && (
          <span className={`absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-full border-2 text-xs font-bold ${selected ? "border-cobalt bg-cobalt text-on-ink" : "border-white bg-paper/80 text-transparent shadow-sm"}`} aria-hidden="true">✓</span>
        )}
        {(item.in_wash_since || item.leaving || item.stored_at || item.repair_since) && (
          <span className={`absolute bottom-2 left-2 rounded-full px-2 py-0.5 text-[11px] font-medium text-ink shadow-sm ${item.in_wash_since ? "bg-info-soft" : item.leaving || item.repair_since ? "bg-warn-soft" : "bg-chalk"}`}>
            {item.in_wash_since ? "In the wash" : item.repair_since ? "Being fixed" : item.leaving === "sell" ? "To sell" : item.leaving === "give" ? "To give away" : item.leaving ? "To donate" : "In storage"}
          </span>
        )}
        {item.back_path && !compact && <span className="absolute bottom-2 right-2 rounded-full bg-paper/90 px-2 py-0.5 text-[11px] text-mute shadow-sm">+ back</span>}
      </div>
      {!compact && (
        <div className="mt-2 flex">
          <span className="hangtag inline-flex max-w-full items-center gap-1.5 text-[0.82rem] font-medium">
            {swatch(item) && <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/15 dark:ring-2 dark:ring-white/45" style={{ background: swatch(item)! }} />}
            <span className="truncate">{item.name || "Untitled"}</span>
          </span>
        </div>
      )}
      {!compact && item.brand && (
        <p className="mt-1 truncate pl-1 text-xs text-mute">{item.brand}{item.size ? `, size ${item.size}` : ""}</p>
      )}
    </>
  );
  if (href) return <Link href={href} className="block min-w-0">{body}</Link>;
  return (
    <button type="button" onClick={onClick} className="block w-full min-w-0 text-left" aria-pressed={selected}>
      {body}
    </button>
  );
}
