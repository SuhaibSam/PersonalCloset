import Link from "next/link";
import type { Metadata } from "next";
import { Wordmark } from "@/components/ui";

// Public: how to delete a HangTag account (the web link Google Play asks for).

export const metadata: Metadata = { title: "Delete your HangTag account" };

export default function DeleteAccountInfo() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <Wordmark />
      <h1 className="mt-8 text-3xl font-extrabold">Delete your HangTag account</h1>
      <p className="mt-3 text-mute">You can delete your account and everything in it at any time, from the app or from this website.</p>

      <h2 className="mt-8 text-xl font-bold">How</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5">
        <li>Sign in to HangTag, in the app or below.</li>
        <li>Go to <b>Me</b>, then <b>Delete my account</b> at the bottom.</li>
        <li>Type <b>DELETE</b> and tap <b>Delete my account forever</b>.</li>
      </ol>
      <Link href="/login?next=%2Faccount%2Fdelete" className="btn btn-primary mt-5">Sign in to delete my account</Link>

      <h2 className="mt-10 text-xl font-bold">What is deleted</h2>
      <p className="mt-3">Straight away and for good: your profile, clothes and all their photos, outfits, plans and wear history, Fabric Studio designs, measurements, friend and partner links, polls and votes, feedback, notification settings, and the link to your Google Drive. Backup files already saved in your own Google Drive stay there, as they&apos;re yours.</p>
      <p className="mt-3">Kept: a record of AI costs with your name removed, so the monthly totals still add up. Nothing else is kept.</p>

      <h2 className="mt-10 text-xl font-bold">Can&apos;t sign in?</h2>
      <p className="mt-3">Use <b>Forgot password</b> on the sign-in page. If that doesn&apos;t work, send feedback from a friend&apos;s account, or see the contact details on the privacy page.</p>
      <Link href="/privacy" className="btn btn-ghost mt-4">Privacy page</Link>
    </main>
  );
}
