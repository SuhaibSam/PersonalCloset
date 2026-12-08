"use client";

import Link from "next/link";
import type { Item } from "@/lib/types";

type Props = {
  item: Item;
  url?: string;
  href?: string;
  onClick?: () => void;
  selected?: boolean;
  compact?: boolean;
};

export function GarmentCard({ item, url, href, onClick, selected, compact }: Props) {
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
        {item.is_private && <span className="absolute left-2 top-2 rounded-full bg-ink/80 px-2 py-0.5 text-[11px] text-white">Only me</span>}
        {item.back_path && !compact && <span className="absolute bottom-2 right-2 rounded-full bg-paper/90 px-2 py-0.5 text-[11px] text-mute shadow-sm">+ back</span>}
      </div>
      {!compact && (
        <div className="mt-2 flex">
          <span className="hangtag inline-flex max-w-full items-center gap-1.5 text-[0.82rem] font-medium">
            {item.color_hex && <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: item.color_hex }} />}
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
