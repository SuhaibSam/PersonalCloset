"use client";

const KEY = "hangtag.invite";

/** An invite code saved from a /join link, used once the person has signed in. */
export const savedInvite = () => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };
export const saveInvite = (code: string) => { try { localStorage.setItem(KEY, code.trim().toUpperCase()); } catch {} };
export const clearInvite = () => { try { localStorage.removeItem(KEY); } catch {} };

export const inviteLink = (code: string) => `${location.origin}/join?code=${encodeURIComponent(code)}`;
