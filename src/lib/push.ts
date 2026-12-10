"use client";

// Notifications on the Android app (friend and partner requests, outfits made for you,
// app updates). On the website this does nothing.

import { safePath } from "./safePath";
import { isNativeApp } from "./native";
import { supabase } from "./supabase";

let token: string | null = null;
let started = false;

/**
 * Ask for permission (once: Android shows "Allow HangTag to send notifications?"), then
 * register this phone for the signed-in person. `open` is called with the page to show
 * when a notification is tapped; `arrived` when one comes in while the app is open.
 */
export async function startPush(open: (url: string) => void, arrived: () => void) {
  if (!isNativeApp()) return;
  if (started) {
    // already set up on this phone (e.g. someone else just signed in): move the notifications
    // to whoever is signed in now
    if (token) await supabase().rpc("register_push", { tok: token, plat: "android" }).then(() => {}, () => {});
    return;
  }
  started = true;
  try {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    await PushNotifications.addListener("registration", async ({ value }) => {
      token = value;
      await supabase().rpc("register_push", { tok: value, plat: "android" });
    });
    await PushNotifications.addListener("registrationError", (e) => console.warn("Notifications unavailable", e));
    await PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
      const url = (notification.data as { url?: string } | undefined)?.url;
      if (url && safePath(url, "") === url) open(url);
    });
    await PushNotifications.addListener("pushNotificationReceived", () => arrived());

    await PushNotifications.createChannel({ id: "hangtag", name: "HangTag", description: "Requests, outfits and app updates", importance: 4, visibility: 1 }).catch(() => {});
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") perm = await PushNotifications.requestPermissions();
    if (perm.receive === "granted") await PushNotifications.register();
  } catch (e) {
    console.warn("Notifications unavailable", e);
  }
}

/** Before signing out: this phone stops getting this account's notifications. */
export async function stopPush() {
  if (!token) return;
  await supabase().rpc("unregister_push", { tok: token }).then(() => {}, () => {});
}

/** Whether notifications are allowed (for Me → Notifications). Null on the website. */
export async function pushPermission(): Promise<"granted" | "denied" | "prompt" | null> {
  if (!isNativeApp()) return null;
  try {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    const p = await PushNotifications.checkPermissions();
    return p.receive === "granted" ? "granted" : p.receive === "denied" ? "denied" : "prompt";
  } catch { return null; }
}
