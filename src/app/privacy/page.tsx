import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/ui";

// Public page (no sign-in needed): Google asks for this link before HangTag can use Google Drive.

export const metadata: Metadata = { title: "Privacy · HangTag" };

const CONTACT = "suhaib3146@gmail.com";
const UPDATED = "18 December 2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="mt-2 space-y-3 leading-relaxed text-ink">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/" aria-label="HangTag home"><Wordmark /></Link>
      <h1 className="mt-8 text-3xl font-extrabold">Privacy</h1>
      <p className="mt-2 text-mute">Last updated {UPDATED}</p>
      <p className="mt-6 leading-relaxed">
        HangTag is a small, invite-only app for keeping track of your clothes and planning outfits with family and friends.
        This page says what it keeps, where, and why, in plain words.
      </p>

      <Section title="What HangTag keeps">
        <ul className="list-disc space-y-2 pl-5">
          <li><b>Your account:</b> your email, username, display name and profile picture.</li>
          <li><b>Your closet:</b> photos of your clothes and the details you add (name, colour, brand, size, notes), how often you wear them, and whether they&apos;re in the wash.</li>
          <li><b>Outfits and designs:</b> outfits you plan, where you wore them and who was there (if you add it), and your Fabric Studio designs.</li>
          <li><b>What you wore when:</b> the days you tapped &ldquo;I wore this&rdquo; on each piece, for your wear stats and HangTag Wrapped. Only you can see it.</li>
          <li><b>Hijab styles</b> you save: their names, photos and steps, and which outfit each goes with. Only you can see them.</li>
          <li><b>Repairs</b> you note down: what needs fixing, the shop and the pick-up day. Only you can see these; friends just see that a piece is being fixed.</li>
          <li><b>Mirror photos</b> you add after wearing an outfit (your Lookbook). Only you can see them; friends can&apos;t, even if they can see your closet.</li>
          <li><b>Body measurements</b>, only if you add them, so outfits can be shown in your shape.</li>
          <li><b>Friends and partners</b> you connect with, and a device code so HangTag can send you notifications.</li>
          <li><b>Polls</b> you start (a picture of each outfit, your question and who you asked) and your votes on friends&apos; polls. Only the person who asked and the friends they asked can see a poll; only the person who asked sees who voted for what.</li>
          <li><b>Copies on your device</b> so HangTag works offline: your closet, outfits and photos as you last saw them, stored in your browser or the app on that device only. They&apos;re deleted when you log out.</li>
          <li><b>Feedback you send</b>, with a screenshot if you attach one, the page you were on and your device type (for example &ldquo;HangTag app on Android&rdquo;).</li>
          <li><b>Error reports:</b> when something breaks in the app, the technical details (the error message, the page, the app version and device type) are sent automatically so it can be fixed. They don&apos;t include your photos or what you typed.</li>
          <li><b>When you last opened HangTag</b>, and on what kind of device, so the person who runs it can see that everything works for everyone.</li>
          <li><b>How fast pages load</b>: how long a page took to show and to respond to a tap, with the page (without any ids or names), the kind of device (phone, tablet or computer) and whether it was the app. These aren&apos;t linked to you, and they&apos;re deleted after 30 days.</li>
        </ul>
      </Section>

      <Section title="Who can see it">
        <p>
          Only you, plus the people you choose: friends see the pieces you share with them, and a partner can plan outfits with you.
          Pieces marked &ldquo;Only me&rdquo; are never shown to anyone else. Measurements are only ever shown to you and your partner.
        </p>
        <p>The person who runs HangTag can see your feedback, error reports, when you last opened the app, and how many pieces and outfits you have (not the pieces themselves), to keep it working well.</p>
        <p>HangTag doesn&apos;t sell your information, show ads, or share it with anyone for marketing.</p>
      </Section>

      <Section title="Where it's stored, and the services HangTag uses">
        <ul className="list-disc space-y-2 pl-5">
          <li><b>Supabase</b> keeps your account and closet details. <b>Cloudflare</b> keeps your photos. <b>Vercel</b> runs the website.</li>
          <li><b>Google Gemini</b> is sent a photo when you ask HangTag to cut out a piece, make a studio photo, suggest outfits or design with Fabric Studio. It&apos;s only used to answer that request.</li>
          <li><b>Open-Meteo</b> is sent your rough location (or the city you type) to get the weather for &ldquo;What should I wear today?&rdquo;.</li>
          <li><b>Firebase</b> delivers notifications to the Android app.</li>
        </ul>
      </Section>

      <Section title="Google sign-in and Google Drive backups">
        <p>If you sign in with Google, HangTag receives your name, email and profile picture from Google, and nothing else.</p>
        <p>
          Backups to Google Drive are off unless you turn them on. If you do, HangTag asks Google for permission to make and update
          files <b>only in its own &ldquo;HangTag backup&rdquo; folder</b> in your Drive (the &ldquo;drive.file&rdquo; permission).
          It can&apos;t see, open or change anything else in your Drive. The backup copies your closet&apos;s photos and details there once a week.
        </p>
        <p>
          You can stop at any time in HangTag → Me → Back up and restore → Disconnect, or at myaccount.google.com/permissions.
          Disconnecting removes HangTag&apos;s access; the backups already in your Drive stay yours.
        </p>
        <p>
          HangTag&apos;s use of information received from Google APIs follows the{" "}
          <a className="font-medium text-cobalt underline" href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>,
          including the Limited Use requirements.
        </p>
      </Section>

      <Section title="Removing your information">
        <p>
          You can delete any piece, outfit, design or mirror photo at any time. Deleted pieces and outfits wait in Recently deleted for
          30 days in case you change your mind (friends can&apos;t see them there), then they&apos;re deleted for good with their photos.
          You can also empty Recently deleted yourself at any time. To protect against mistakes, a copy of the database (not photos) is
          made every night and kept for 14 days in the same Cloudflare storage as the photos, where only the person who runs HangTag
          can open it. Something you delete for good disappears from these copies within 14 days. To delete your whole account and
          everything in it, open <b>Me → Delete my account</b> (see <a className="font-medium text-cobalt underline" href="/delete-account">how to delete your account</a>),
          or email <a className="font-medium text-cobalt underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.
        </p>
      </Section>

      <Section title="Questions">
        <p>Email <a className="font-medium text-cobalt underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
      </Section>
    </main>
  );
}
