"use client";

import { useCallback, useEffect, useState } from "react";
import { installedAppVersion, isAndroid, isIOS, latestRelease, newer, type Release } from "@/lib/appVersion";
import { HangTag, isNativeApp, nativeAppVersion, openInBrowser } from "@/lib/native";
import { pushPermission } from "@/lib/push";
import { ErrorNote } from "./ui";

/** Me → HangTag app: check for a new Android app on GitHub and download it. */
/** `bare`: no card or heading (when shown inside a collapsible row on Me). */
export function AppUpdates({ bare = false }: { bare?: boolean } = {}) {
  const [installed, setInstalled] = useState<string | null>(null);
  const [platform, setPlatform] = useState<"android" | "ios" | "other">("other");
  const [release, setRelease] = useState<Release | null>(null);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");
  const [notif, setNotif] = useState<"granted" | "denied" | "prompt" | null>(null);
  useEffect(() => {
    const read = () => pushPermission().then(setNotif);
    read();
    document.addEventListener("visibilitychange", read); // back from the phone's settings
    return () => document.removeEventListener("visibilitychange", read);
  }, []);

  const check = useCallback(async () => {
    setChecking(true); setError("");
    try { setRelease(await latestRelease()); setChecked(true); }
    catch (e) { setError((e as Error).message); }
    finally { setChecking(false); }
  }, []);

  useEffect(() => {
    (async () => {
      const v = (await nativeAppVersion()) ?? installedAppVersion();
      setInstalled(v);
      setPlatform(isAndroid() ? "android" : isIOS() ? "ios" : "other");
      if (v) check(); // in the app: look for an update straight away
    })();
  }, [check]);

  const update = installed && release && release.apk && newer(release.version, installed);

  return (
    <section id="app" className={bare ? "" : "mt-5 scroll-mt-24 rounded-2xl bg-paper p-5"}>
      {!bare && <h2 className="text-lg font-bold">HangTag app</h2>}

      {installed ? (
        <>
          <p className="mt-1 text-sm text-mute">You&apos;re using the Android app, version {installed}.</p>
          {update ? (
            <div className="mt-4 rounded-xl bg-[#e8edff] p-4">
              <p className="font-semibold">Version {release!.version} is available</p>
              {release!.notes && <p className="mt-1 line-clamp-4 whitespace-pre-line text-sm">{release!.notes}</p>}
              <a href={release!.apk!} className="btn btn-primary mt-3 inline-flex" rel="noreferrer"
                onClick={(e) => { if (isNativeApp()) { e.preventDefault(); openInBrowser(release!.apk!); } }}>Download update</a>
              <p className="mt-2 text-xs text-mute">Your phone downloads HangTag.apk. Open it from the notification and tap <b>Update</b>. Your closet and login stay as they are.</p>
            </div>
          ) : checked ? (
            <p className="mt-3 inline-flex items-center gap-1 rounded-full bg-[#e6f4ea] px-3 py-1.5 text-sm font-medium text-[#1e6b3a]">✓ You have the latest version</p>
          ) : null}
          <div className="mt-3">
            <button className="btn btn-ghost" onClick={check} disabled={checking}>{checking ? "Checking…" : "Check for updates"}</button>
          </div>
          {notif && (
            <div className="mt-4 border-t border-line pt-4 text-sm">
              <p className="font-semibold">Notifications</p>
              {notif === "granted" ? (
                <p className="mt-1 text-mute">On. You&apos;ll hear about friend and partner requests, outfits made for you and app updates.</p>
              ) : (
                <>
                  <p className="mt-1 text-mute">Off, so you won&apos;t hear about friend requests or app updates. Turn them on in your phone&apos;s settings for HangTag.</p>
                  <button className="btn btn-ghost mt-2" onClick={() => HangTag.openAppSettings()}>Open settings</button>
                </>
              )}
            </div>
          )}
        </>
      ) : platform === "android" ? (
        <>
          <p className="mt-1 text-sm text-mute">Get HangTag as an Android app: its own icon, and <b>Share → HangTag</b> from any app to try things on or add them to your closet.</p>
          {release?.apk
            ? <a href={release.apk} className="btn btn-primary mt-4 inline-flex" rel="noreferrer">Download HangTag.apk ({release.version})</a>
            : <button className="btn btn-primary mt-4" onClick={check} disabled={checking}>{checking ? "Looking…" : "Get the Android app"}</button>}
          {release && !release.apk && <p className="mt-2 text-sm text-mute">The latest release doesn&apos;t have an app file yet. Try again in a few minutes.</p>}
          <p className="mt-2 text-xs text-mute">Android will ask you to allow installing from your browser the first time. That&apos;s normal for apps that aren&apos;t from the Play Store.</p>
        </>
      ) : platform === "ios" ? (
        <p className="mt-1 text-sm text-mute">On iPhone, use HangTag from your home screen: in Safari tap <b>Share</b>, then <b>Add to Home Screen</b>.</p>
      ) : (
        <p className="mt-1 text-sm text-mute">Open HangTag on your Android phone to get the app, or on iPhone add it to your home screen from Safari.</p>
      )}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}
