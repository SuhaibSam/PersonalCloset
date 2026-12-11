"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HangTag, readPhoto, type Album, type GalleryPhoto, type PhotoAccess } from "@/lib/native";

const PAGE = 60;

/**
 * The HangTag app's own gallery (like WhatsApp's attach → Gallery): asks for access to
 * photos once, then shows albums and photos right in the page. Only used in the Android app.
 */
const MAX_PICK = 30; // photos chosen at once

export function PhotoPicker({ open, multiple = false, title = "Choose photos", onPick, onClose, onOtherApps }: {
  open: boolean;
  multiple?: boolean;
  title?: string;
  onPick: (files: File[]) => void;
  onClose: () => void;
  /** Android's own chooser (Files, other apps) as a fallback. */
  onOtherApps?: () => void;
}) {
  const [access, setAccess] = useState<PhotoAccess | "checking" | "asked-none">("checking");
  const [albums, setAlbums] = useState<Album[]>([]);
  const [total, setTotal] = useState(0);
  const [album, setAlbum] = useState<string | undefined>(undefined);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const more = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  const loadAlbums = useCallback(async () => {
    try {
      const r = await HangTag.albums();
      setAlbums(r.albums); setTotal(r.total);
    } catch (e) { setError((e as Error).message); }
  }, []);

  const loadPhotos = useCallback(async (reset: boolean, which = album) => {
    if (busy.current) return;
    busy.current = true; setLoading(true);
    try {
      const r = await HangTag.photos({ album: which, offset: reset ? 0 : photos.length, limit: PAGE });
      setPhotos((p) => (reset ? r.items : [...p, ...r.items]));
      setCount(r.total);
    } catch (e) { setError((e as Error).message); }
    finally { busy.current = false; setLoading(false); }
  }, [album, photos.length]);

  // on open: check access, then load
  useEffect(() => {
    if (!open) return;
    setPicked([]); setError(""); setOpening(false);
    HangTag.photoAccess().then(({ access }) => setAccess(access)).catch(() => setAccess("none"));
  }, [open]);
  useEffect(() => {
    if (open && (access === "all" || access === "limited")) { loadAlbums(); loadPhotos(true); }
  }, [open, access]); // eslint-disable-line react-hooks/exhaustive-deps

  // more photos when scrolling to the bottom
  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && photos.length < count) loadPhotos(false); }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [photos.length, count, loadPhotos]);

  async function ask() {
    const { access } = await HangTag.requestPhotoAccess();
    setAccess(access === "none" ? "asked-none" : access);
  }

  function chooseAlbum(id?: string) {
    setAlbum(id); setPhotos([]); setCount(0);
    loadPhotos(true, id);
  }

  async function finish(ids: string[]) {
    if (!ids.length) return;
    setOpening(true); setError("");
    try {
      // one at a time, so many large photos aren't all held in memory at once
      const files: File[] = [];
      for (let i = 0; i < ids.length; i++) files.push(await readPhoto(ids[i], `photo-${i + 1}.jpg`));
      onPick(files);
      onClose();
    } catch (e) {
      setError((e as Error).message); setOpening(false);
    }
  }

  function tap(id: string) {
    if (!multiple) { finish([id]); return; }
    if (!picked.includes(id) && picked.length >= MAX_PICK) {
      setError(`Up to ${MAX_PICK} photos at a time. Add these, then use "+ More photos" for the rest.`);
      return;
    }
    setError("");
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }

  if (!open) return null;
  const granted = access === "all" || access === "limited";

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-paper pt-[env(safe-area-inset-top,0px)]" role="dialog" aria-modal="true" aria-label={title}>
      <header className="flex items-center gap-2 border-b border-line bg-paper px-4 py-3">
        <button className="-ml-1 grid h-10 w-10 place-items-center rounded-full text-2xl leading-none" onClick={onClose} aria-label="Close">×</button>
        <h2 className="min-w-0 flex-1 truncate font-display text-lg font-bold">{title}</h2>
        {onOtherApps && <button className="chip !py-1.5 text-sm" onClick={() => { onClose(); onOtherApps(); }}>Other apps</button>}
      </header>

      {access === "checking" && <p className="p-6 text-mute">Opening your photos…</p>}

      {(access === "none" || access === "asked-none") && (
        <div className="mx-auto max-w-sm p-6 text-center">
          <p className="mt-6 font-display text-xl font-bold">Let HangTag see your photos</p>
          <p className="mt-2 text-sm text-mute">So you can pick clothes straight from your gallery. HangTag only uploads the photos you choose.</p>
          {access === "none" ? (
            <button className="btn btn-primary mt-6 w-full !py-3" onClick={ask}>Allow access to photos</button>
          ) : (
            <>
              <p className="mt-4 text-sm">Photo access is turned off for HangTag. Turn on <b>Photos and videos</b> in its settings.</p>
              <button className="btn btn-primary mt-4 w-full !py-3" onClick={() => HangTag.openAppSettings()}>Open settings</button>
              <button className="btn btn-ghost mt-2 w-full" onClick={ask}>Ask again</button>
            </>
          )}
          {onOtherApps && <button className="mt-4 text-sm font-medium text-cobalt" onClick={() => { onClose(); onOtherApps(); }}>Use another app instead</button>}
        </div>
      )}

      {granted && (
        <>
          {access === "limited" && (
            <p className="flex items-center gap-2 bg-warn-soft px-4 py-2 text-sm">
              <span className="min-w-0 flex-1">HangTag can see only the photos you selected.</span>
              <button className="shrink-0 font-semibold text-cobalt" onClick={ask}>Change</button>
            </p>
          )}
          <div className="flex gap-2 overflow-x-auto border-b border-line bg-paper px-4 py-2.5">
            <button className="chip shrink-0 whitespace-nowrap" aria-pressed={!album} onClick={() => chooseAlbum(undefined)}>All photos <span className="text-mute">{total}</span></button>
            {albums.map((a) => (
              <button key={a.id} className="chip inline-flex shrink-0 items-center gap-2 !pl-1.5" aria-pressed={album === a.id} onClick={() => chooseAlbum(a.id)}>
                {a.cover && <img src={a.cover} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />}
                <span className="whitespace-nowrap">{a.name} <span className="text-mute">{a.count}</span></span>
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {photos.length === 0 && !loading && <p className="p-6 text-mute">No photos here.</p>}
            <div className="grid grid-cols-3 gap-0.5 sm:grid-cols-5">
              {photos.map((p) => {
                const n = picked.indexOf(p.id);
                return (
                  <button key={p.id} className="relative aspect-square overflow-hidden bg-line" onClick={() => tap(p.id)} aria-pressed={n >= 0} disabled={opening}>
                    <img src={p.thumb} alt="" className={`h-full w-full object-cover transition-transform ${n >= 0 ? "scale-90 rounded-lg" : ""}`} loading="lazy" />
                    {multiple && (
                      <span className={`absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full border-2 border-white text-xs font-bold shadow ${n >= 0 ? "bg-cobalt text-on-ink" : "bg-black/20"}`}>
                        {n >= 0 ? n + 1 : ""}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div ref={more} className="h-10" />
            {loading && <p className="pb-6 text-center text-sm text-mute">Loading photos…</p>}
          </div>

          {error && <p className="bg-paper px-4 py-2 text-sm text-err">{error}</p>}
          {(multiple || opening) && (
            <footer className="border-t border-line bg-paper px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button className="btn btn-primary w-full !py-3" disabled={!picked.length || opening} onClick={() => finish(picked)}>
                {opening ? "Opening photos…" : picked.length ? `Add ${picked.length} photo${picked.length > 1 ? "s" : ""}` : "Tap photos to choose them"}
              </button>
            </footer>
          )}
        </>
      )}
    </div>
  );
}
