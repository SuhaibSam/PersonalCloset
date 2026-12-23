// "What's new": shown once to everyone after an update, newest first.
//
// ┌─────────────────────────────────────────────────────────────────────────────────────┐
// │ EVERY UPDATE THAT ADDS OR CHANGES SOMETHING PEOPLE CAN SEE: add an entry at the TOP │
// │ of UPDATES, with a new id. Everyone who hasn't seen it gets it once, on their next  │
// │ visit, as an illustrated tour. Give each thing a picture (art). Mark bug fixes with │
// │ fix: true (shown as "Fixed", not "New"). Big features: also                         │
// │ add them to the welcome tour (components/Guide.tsx).                                │
// └─────────────────────────────────────────────────────────────────────────────────────┘

/** The picture for each new thing (drawn in components/WhatsNew.tsx; add one for a new feature). */
export type NewArt = "clearout" | "laundry" | "people" | "reminder" | "backup" | "widget" | "looks" | "feedback" | "dashboard" | "measure" | "poll" | "offline" | "account" | "limits" | "fields"
  | "wrapped" | "finish" | "storage" | "selfie" | "bin" | "bulk" | "uptime" | "speed"
  | "styleit" | "repairs" | "gaps" | "search" | "dbbackup"
  | "prep" | "hijabstyles" | "anothercolour";

export type NewThing = {
  title: string;
  art: NewArt;
  body: string;
  /** A "Show me" button that opens the feature. */
  go?: { label?: string; href: string };
  /** Only in the Android app (shown with a note to everyone else). */
  android?: boolean;
  /** Only shown to the site owner (e.g. admin tools). */
  owner?: boolean;
  /** A fix to something that already existed, not a new feature: shown as "Fixed". */
  fix?: boolean;
};

export type Update = { id: string; date: string; title: string; things: NewThing[] };

export const UPDATES: Update[] = [
  {
    id: "2026-12-j",
    date: "December 2026",
    title: "Suggestions that fit you",
    things: [
      {
        title: "Closet gaps for men's closets",
        art: "gaps",
        fix: true,
        body: "Closet gaps no longer suggests skirts, bags, hijabs or jewellery for a men's closet. It follows Me → Men's or women's clothes, or works it out from your clothes.",
        go: { label: "See my gaps", href: "/gaps" },
      },
    ],
  },
  {
    id: "2026-12-i",
    date: "December 2026",
    title: "Smoother and safer",
    things: [
      {
        title: "Leave without saving?",
        art: "prep",
        fix: true,
        body: "Changed an outfit or a piece's details and tapped away, or swiped back? HangTag now asks before your changes are lost.",
      },
      {
        title: "Your closet remembers its filters",
        art: "search",
        fix: true,
        body: "Search or pick a filter, open a piece, then go back: your search and filters are still there.",
      },
      {
        title: "Safer delete questions",
        art: "bin",
        fix: true,
        body: "When HangTag asks “Delete?”, Cancel is now the button that’s ready, so a stray press of Enter never deletes anything.",
      },
    ],
  },
  {
    id: "2026-12-h",
    date: "December 2026",
    title: "Ready for tomorrow",
    things: [
      {
        title: "Tonight's prep",
        art: "prep",
        body: "Planned an outfit for tomorrow? From 5pm, Today shows what to do tonight: iron the linen shirt, wash the trousers, collect the abaya from the tailor. Tick them off as you go.",
        go: { label: "Plan an outfit", href: "/outfits/edit" },
      },
      {
        title: "Hijab styles",
        art: "hijabstyles",
        body: "Save the ways you tie your hijab, with a photo and the steps. When you plan an outfit with a hijab, HangTag suggests a style that suits it.",
        go: { label: "Add a style", href: "/hijab-styles" },
      },
      {
        title: "Another colour",
        art: "anothercolour",
        body: "Bought the same top in another colour? Open the first one and tap Add another colour. Take a photo and everything else is copied.",
        go: { label: "Open my closet", href: "/closet" },
      },
    ],
  },
  {
    id: "2026-12-g",
    date: "December 2026",
    title: "More from what you own",
    things: [
      {
        title: "Style it 5 ways",
        art: "styleit",
        body: "Open any piece and tap Style it 5 ways: five outfits built around it from your own closet, from relaxed to dressed up. Save the ones you like.",
        go: { label: "Open my closet", href: "/closet" },
      },
      {
        title: "Search in plain words",
        art: "search",
        body: "Type what you're after, like “green dress for a wedding” or “something warm and black”, and your closet finds it. It shows what it understood under the search box.",
        go: { label: "Try it", href: "/closet" },
      },
      {
        title: "Closet gaps",
        art: "gaps",
        body: "What's missing, worked out from what you own: “A camel bag would go with 23 of your pieces.” Plus pieces that nothing else goes with. In Me.",
        go: { label: "See my gaps", href: "/gaps" },
      },
      {
        title: "Tailor and repairs",
        art: "repairs",
        body: "Missing a button or need a hem taken up? Open the piece and tap Needs fixing. Outfit ideas skip it, and you get a reminder the evening before pick-up.",
        go: { label: "Open Tailor and repairs", href: "/repairs" },
      },
      {
        title: "Nightly database backups",
        art: "dbbackup",
        owner: true,
        body: "Every night everyone's clothes, outfits and settings are copied to Cloudflare, and the last 14 are kept. If something is deleted by mistake, bring back what's missing from the dashboard.",
        go: { label: "Open the dashboard", href: "/admin" },
      },
    ],
  },
  {
    id: "2026-12-f",
    date: "December 2026",
    title: "Your year in clothes",
    things: [
      {
        title: "HangTag Wrapped",
        art: "wrapped",
        body: "Your year in clothes: days dressed, your most-worn piece, your top colours, one you rediscovered and your style type. Then share the card.",
        go: { label: "See my Wrapped", href: "/wrapped" },
      },
      {
        title: "Finish the look",
        art: "finish",
        body: "Making an outfit? Tap Finish the look for shoes, a bag, a scarf or jewellery that go with it, by colour and how dressy it is. One tap adds it.",
        go: { label: "Make an outfit", href: "/outfits/edit" },
      },
      {
        title: "Seasonal storage",
        art: "storage",
        body: "Put away what's out of season. It stays in your closet with an In storage badge, and outfit ideas skip it. When the season turns, Today offers to bring it back out.",
        go: { label: "Open my closet", href: "/closet" },
      },
      {
        title: "Wear-it selfies",
        art: "selfie",
        body: "After “I wore this” on an outfit, add a mirror photo. They're kept in your Lookbook, in Me. Only you can see them.",
        go: { label: "Open my Lookbook", href: "/lookbook" },
      },
      {
        title: "Recently deleted",
        art: "bin",
        body: "Deleted a piece or an outfit by mistake? It waits in Recently deleted, in Me, for 30 days. Bring it back with one tap.",
        go: { label: "Open Recently deleted", href: "/bin" },
      },
      {
        title: "Edit many at once",
        art: "bulk",
        body: "In your closet, tap Select, pick pieces, then Edit: change the category, seasons or who can see them, put them in storage, or delete them, all at once.",
        go: { label: "Open my closet", href: "/closet" },
      },
      {
        title: "Site-down alerts",
        art: "uptime",
        owner: true,
        body: "GitHub checks HangTag every 15 minutes. If it stops answering, you get an email, and a notification when it's back. Uptime is on your dashboard.",
        go: { label: "Open the dashboard", href: "/admin" },
      },
      {
        title: "App speed report",
        art: "speed",
        owner: true,
        body: "See how fast HangTag is on people's phones: how quickly pages show and taps respond, and which pages are slowest. No names, just the page.",
        go: { label: "Open the dashboard", href: "/admin" },
      },
    ],
  },
  {
    id: "2026-12-e",
    date: "December 2026",
    title: "Details that fit the piece",
    things: [
      {
        title: "Details that fit the piece",
        art: "fields",
        fix: true,
        body: "Watches, jewellery, shoes and bags no longer ask for a fabric or go in the wash. A watch has a case size, a ring a ring size, shoes a shoe size.",
      },
    ],
  },
  {
    id: "2026-12-d",
    date: "December 2026",
    title: "Help me choose, and offline",
    things: [
      {
        title: "Help me choose",
        art: "poll",
        body: "Can't decide? Put 2 or 3 of your outfits up and let friends vote. You'll see the votes come in, with what they said.",
        go: { label: "Start a poll", href: "/polls/new" },
      },
      {
        title: "Works offline",
        art: "offline",
        body: "No signal in the mall or on a flight? Your closet, outfits and photos still open. Making changes needs the internet.",
      },
      {
        title: "Delete my account",
        art: "account",
        body: "If you ever want to leave, you can delete your account and everything in it yourself, from the bottom of Me.",
      },
      {
        title: "Free plans and automatic checks",
        art: "limits",
        body: "The dashboard shows how full Supabase and Cloudflare are, with an alert at 80%. Every upload is now checked first, and one that fails isn't published.",
        go: { label: "Open the dashboard", href: "/admin" },
        owner: true,
      },
    ],
  },
  {
    id: "2026-12-c",
    date: "December 2026",
    title: "Measurements, fixed",
    things: [
      {
        title: "Your measurements stay as you type them",
        art: "measure",
        fix: true,
        body: "36 inches now stays 36, and units no longer switch while you type. Height can be in cm or feet, separate from the rest. If a number looks mixed up, HangTag offers to fix it.",
        go: { label: "Check my measurements", href: "/settings" },
      },
    ],
  },
  {
    id: "2026-12-b",
    date: "December 2026",
    title: "Send feedback",
    things: [
      {
        title: "Send feedback",
        art: "feedback",
        body: "Found a problem or have an idea? Send it from Me → Send feedback, with a screenshot if it helps. You'll get a notification when there's a reply. If something breaks, HangTag also quietly reports it so it can be fixed.",
        go: { href: "/feedback" },
      },
      {
        title: "Your admin dashboard",
        art: "dashboard",
        body: "Everyone at a glance: when they were last here, their closet, AI use and backups. Plus feedback to reply to, and problems from people's phones, grouped and counted.",
        go: { href: "/admin" },
        owner: true,
      },
    ],
  },
  {
    id: "2026-12-a",
    date: "December 2026",
    title: "Laundry, clear out, Drive backups and more",
    things: [
      {
        title: "Clear out",
        art: "clearout",
        body: "HangTag finds pieces you haven't worn in six months, or you can choose them yourself. Decide for each one: keep, donate, sell or give away.",
        go: { href: "/clearout" },
      },
      {
        title: "Laundry",
        art: "laundry",
        body: "Tap “I wore this” and tops, bottoms and dresses go in the wash. Outfit ideas skip them until you mark them clean. Find them under “In the wash” in your closet.",
        go: { href: "/closet" },
      },
      {
        title: "Who saw it, and where",
        art: "people",
        body: "When you wear an outfit, add the occasion and who was there. Next time you plan something for the same people, HangTag tells you if they've already seen those pieces.",
        go: { href: "/outfits" },
      },
      {
        title: "“Did you wear it?”",
        art: "reminder",
        body: "Plan an outfit for a day and that evening you’ll get a reminder to tick it off, so your wear stats stay right.",
        android: true,
      },
      {
        title: "Backups to your Google Drive",
        art: "backup",
        body: "Turn it on once and your closet, outfits and fabric designs are copied to your own Drive. New phone? Restore everything from a backup or straight from Drive.",
        go: { href: "/settings#backup" },
      },
      {
        title: "Home-screen widget",
        art: "widget",
        body: "Today's outfit on your phone's home screen. Update the HangTag app, then long-press your home screen → Widgets → HangTag.",
        go: { label: "Update the app", href: "/settings#app" },
        android: true,
      },
      {
        title: "Outfits look more real",
        art: "looks",
        body: "Hijabs and dupattas sit on the shoulders like they're worn, and tops with a longer back (like peplums) tuck it behind your skirt or trousers.",
      },
    ],
  },
];

export const LATEST = UPDATES[0];

const key = (uid: string) => `hangtag.whatsnew.${uid}`;

/** The newest update this person has seen (on this device). */
export function seenUpdate(uid: string): string | null {
  try { return localStorage.getItem(key(uid)); } catch { return LATEST.id; } // no storage: never nag
}

/** They've seen everything up to now (or the tour, which covers it all). */
export function markUpdatesSeen(uid: string) {
  try { localStorage.setItem(key(uid), LATEST.id); } catch { /* private mode */ }
}

export const OPEN_WHATS_NEW = "hangtag-whats-new";
/** Open "What's new" from anywhere (Me page). */
export const openWhatsNew = () => window.dispatchEvent(new Event(OPEN_WHATS_NEW));
