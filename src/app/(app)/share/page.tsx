"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PageTitle, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { handOff } from "@/lib/handoff";
import { takeCollectedShare } from "@/lib/native";

type Shared = { files: File[]; urls: string[]; title: string; text: string; link: string };

/** Something was shared to HangTag from another app: choose what to do with it. */
export default function SharePage() {
  const router = useRouter();
  const { session } = useAuth();
  const [inbox, setInbox] = useState("");
  const [forward, setForward] = useState<{ to: string; mode?: string } | null>(null);
  const [shared, setShared] = useState<Shared | null | undefined>(undefined);
  const [missed, setMissed] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    setMissed(q.has("missed") || q.has("failed"));
    (async () => {
      // shared into the HangTag app (2.0+): already collected from the phone
      if (q.has("native")) {
        const { files, text } = takeCollectedShare();
        if (files.length) { setShared({ files, urls: files.map((f) => URL.createObjectURL(f)), title: "", text: "", link: "" }); return; }
        if (text) { setShared({ files: [], urls: [], title: "", text, link: text.match(/https?:\/\/\S+/)?.[0] ?? text }); return; }
        setShared(null); return;
      }
      // shared from the HangTag Android app 1.x: the photos wait on the server under a one-time code
      const code = q.get("inbox");
      const to = q.get("to");
      if (to && /^\/(add|tryon|fabric)$/.test(to)) setForward({ to, mode: q.get("mode") ?? undefined });
      if (code && session) {
        try {
          const r = await fetch(`/api/share-inbox?code=${encodeURIComponent(code)}`, { headers: { authorization: `Bearer ${session.access_token}` } });
          const { urls = [] } = await r.json();
          const files = await Promise.all((urls as string[]).map(async (u, i) => {
            const blob = await (await fetch(u)).blob();
            return new File([blob], `shared-${i + 1}.jpg`, { type: blob.type || "image/jpeg" });
          }));
          setInbox(code);
          setShared({ files, urls: files.map((f) => URL.createObjectURL(f)), title: "", text: "", link: "" });
        } catch { setShared(null); }
        return;
      }
      // a link or text shared from the app
      const text = q.get("text");
      if (text) { setShared({ files: [], urls: [], title: "", text, link: text.match(/https?:\/\/\S+/)?.[0] ?? text }); return; }
      try {
        const cache = await caches.open("hangtag-share");
        const metaRes = await cache.match("/shared/meta");
        if (!metaRes) return setShared(null);
        const meta = await metaRes.json();
        const files: File[] = [];
        for (let i = 0; i < meta.count; i++) {
          const r = await cache.match(`/shared/${i}`);
          if (!r) continue;
          const blob = await r.blob();
          files.push(new File([blob], decodeURIComponent(r.headers.get("x-name") ?? `photo-${i}.jpg`), { type: blob.type || "image/jpeg" }));
        }
        setShared({ files, urls: files.map((f) => URL.createObjectURL(f)), title: meta.title, text: meta.text, link: meta.url || (String(meta.text).match(/https?:\/\/\S+/)?.[0] ?? "") });
      } catch { setShared(null); }
    })();
  }, [session]);

  // another share arrives while this page is open (Android app)
  useEffect(() => {
    const again = () => {
      const { files, text } = takeCollectedShare();
      if (files.length) setShared({ files, urls: files.map((f) => URL.createObjectURL(f)), title: "", text: "", link: "" });
      else if (text) setShared({ files: [], urls: [], title: "", text, link: text.match(/https?:\/\/\S+/)?.[0] ?? text });
    };
    window.addEventListener("hangtag-shared", again);
    return () => window.removeEventListener("hangtag-shared", again);
  }, []);

  // photos picked with "Choose photos" in the app go straight back to that page
  useEffect(() => {
    if (forward && shared && shared.files.length) go(forward.to as "/tryon" | "/add" | "/fabric", forward.mode);
  }, [forward, shared]); // eslint-disable-line react-hooks/exhaustive-deps

  function go(to: "/tryon" | "/add" | "/fabric", mode?: string) {
    if (!shared) return;
    handOff(to === "/add" ? shared.files : shared.files.slice(0, 1), to, mode);
    caches.delete("hangtag-share").catch(() => {});
    if (inbox && session) fetch(`/api/share-inbox?code=${inbox}`, { method: "DELETE", headers: { authorization: `Bearer ${session.access_token}` } }).catch(() => {});
    router.push(to);
  }

  if (shared === undefined || (forward && shared?.files.length)) return <Spinner label={forward ? "Bringing your photos in…" : "Opening what you shared…"} />;

  if (!shared || (!shared.files.length && !shared.link)) {
    return (
      <div className="max-w-xl">
        <PageTitle>Share to HangTag</PageTitle>
        <p className="text-mute">
          {missed
            ? "That share didn't come through. Go back and share the photo again."
            : "Nothing to show. In another app (your gallery, a shopping app, a screenshot) tap Share and pick HangTag to send photos here."}
        </p>
        <Link href="/closet" className="btn btn-ghost mt-6">Go to my closet</Link>
      </div>
    );
  }

  const one = shared.files.length === 1;
  return (
    <div className="max-w-xl">
      <PageTitle>What should HangTag do?</PageTitle>
      {shared.files.length > 0 ? (
        <>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {shared.urls.map((u, i) => <img key={u} src={u} alt={`Shared photo ${i + 1}`} className="h-36 w-auto shrink-0 rounded-xl object-cover" />)}
          </div>
          <div className="mt-6 grid gap-3">
            <Choice onClick={() => go("/tryon")} title="Try it on" body={`See ${one ? "it" : "the first photo"} on you, with your own clothes, before you buy.`} strong />
            <Choice onClick={() => go("/add")} title={one ? "Add to my closet" : `Add ${shared.files.length} photos to my closet`} body="It's mine already: cut it out and save it." />
            <Choice onClick={() => go("/fabric")} title="Design with this fabric" body="Turn a fabric photo into a saree, a kandura, a shirt…" />
          </div>
        </>
      ) : (
        <div className="rounded-2xl bg-paper p-5">
          <p className="text-sm text-mute">You shared a link{shared.title ? `: ${shared.title}` : ""}.</p>
          <p className="mt-1 break-all text-sm">{shared.link}</p>
          <p className="mt-3 text-sm">HangTag needs a picture to try it on. Take a screenshot of the product, then share the screenshot to HangTag.</p>
          <a href={shared.link} target="_blank" rel="noreferrer" className="btn btn-ghost mt-4">Open the link</a>
        </div>
      )}
    </div>
  );
}

function Choice({ title, body, onClick, strong }: { title: string; body: string; onClick: () => void; strong?: boolean }) {
  return (
    <button onClick={onClick} className={`rounded-2xl p-4 text-left ${strong ? "bg-ink text-on-ink hover:bg-cobalt" : "bg-paper shadow-[inset_0_0_0_1px_var(--color-line)] hover:shadow-[inset_0_0_0_1px_var(--color-ink)]"}`}>
      <span className="block font-display text-lg font-bold">{title}</span>
      <span className={`text-sm ${strong ? "text-on-ink/75" : "text-mute"}`}>{body}</span>
    </button>
  );
}
