// Terms, Privacy and About, written once for the website and the app. Plain data so both can render it their own way.
// Everything said here about data must be true of the code; the Terms' "up to a day" matches the 24-hour cache cap.

/** Text, or text that links somewhere. */
export type Part = string | { text: string; href: string };
/** A paragraph, or a bulleted list, made of parts (plain text or a link). */
export type Block = { p: Part[] } | { ul: Part[][] };
/** A run of blocks under an optional heading. */
export type Section = { heading?: string; blocks: Block[] };
/** The legal pages the site has. */
export type LegalSlug = "about" | "terms" | "privacy";
/** A legal page: its title, the date it was last changed, whether it is still a draft awaiting legal review, and its sections. */
export type LegalDoc = { slug: LegalSlug; title: string; updated: string; /** Draft text waits for a lawyer's review. */ draft: boolean; sections: Section[] };

/** Where riders write to us. */
export const CONTACT_EMAIL = "clubmyto@gmail.com";
/** The community Discord, where riders suggest improvements. */
export const DISCORD_URL = "https://discord.gg/DsC3nW46";
/** The address of the Myto shop. */
export const MYTO_URL = "https://myto-moto.com";
/** The line about where the app is made, shown with the site footer. */
export const MADE_IN_INDIA = "Proudly made in India";
/** The word a person types to confirm deleting their account, on the website and in the app. */
export const DELETE_CONFIRMATION = "delete";
/** The legal pages in the order they are listed. */
export const LEGAL_SLUGS: readonly LegalSlug[] = ["about", "terms", "privacy"];

const UPDATED = "15 November 2026";
const email: Part = { text: CONTACT_EMAIL, href: `mailto:${CONTACT_EMAIL}` };
const myto: Part = { text: "myto-moto", href: MYTO_URL };
const p = (...parts: Part[]): Block => ({ p: parts });
const ul = (...items: Part[][]): Block => ({ ul: items });

/** The text of every legal page. */
export const legalDocs: Record<LegalSlug, LegalDoc> = {
  about: {
    slug: "about",
    title: "About Moto Trails",
    updated: UPDATED,
    draft: false,
    sections: [
      {
        blocks: [
          p("Moto Trails is a community-powered directory of motorcycle trails. Riders share trails; moderators check them, with special care for one question: are riders allowed here?"),
          p("We open one country at a time, and only where someone who knows the local rules can check trails. We started in India. Other countries show as coming soon until then."),
          p("Moto Trails is a project by ", myto, `. ${MADE_IN_INDIA}.`),
        ],
      },
      {
        heading: "How we handle access",
        blocks: [
          ul(
            ["Every trail shows who can ride it, how we know, and when that was last checked."],
            ['We say "unknown" when we don\'t know. We never present uncertain access as fact.'],
            ["Trails on private land or in protected areas are not published as open to everyone."],
          ),
        ],
      },
      {
        heading: "Contact",
        blocks: [
          p('To report a problem with a trail, use "Report an issue" on its page, or email ', email, ". Landowners and authorities who want a trail removed or corrected can do the same, and we hold such requests for review first."),
        ],
      },
    ],
  },

  terms: {
    slug: "terms",
    title: "Terms of use",
    updated: UPDATED,
    draft: true,
    sections: [
      {
        heading: "Using Moto Trails",
        blocks: [
          p("Moto Trails shows trails shared by riders and checked by moderators. We make no promise that any trail is open, safe or legal to ride on a given day. You are responsible for checking access and conditions and for riding within the law and your ability. Riding is at your own risk. The app does not replace emergency services."),
        ],
      },
      {
        heading: "Where Moto Trails is open",
        blocks: [
          p("We list trails only in countries we have opened, and we say so plainly for the rest. Rules about where motorcycles may ride differ from country to country and from place to place. Wherever you ride, you must follow the local law and the landowner's wishes, whatever a trail page says."),
        ],
      },
      {
        heading: "What you submit",
        blocks: [
          p("You confirm that you rode or know the trail first-hand, that you did not trespass to collect it, and that you may share what you submit. You allow Moto Trails to publish your trail details, photos and GPX, to let other riders use and share them, and to credit you by display name."),
        ],
      },
      {
        heading: "What we may do",
        blocks: [
          p("We may edit, withhold or remove content, including at the request of landowners or authorities, and we may suspend accounts that misuse the service. A removal can take up to a day to appear everywhere, because the website and the app keep copies of trail information to stay fast."),
        ],
      },
      {
        heading: "Taking a trail down",
        blocks: [
          p('Landowners and authorities can ask us to remove or correct a trail by emailing ', email, ' or using "Report an issue" on the trail\'s page. We hold such requests for review first.'),
        ],
      },
      {
        heading: "Being a good member",
        blocks: [p("Be respectful. Do not post other people's personal details, and do not use club features to pester anyone.")],
      },
      {
        heading: "Governing law",
        blocks: [
          p("These terms were written for use in India. Which country's law governs them, and which courts decide disputes, will be confirmed after legal review as we open in more countries. Until then, nothing here limits any right you have under the law of the country where you live that cannot be waived by agreement."),
        ],
      },
      {
        heading: "Donations",
        blocks: [p("Donations go to Myto, are not a charity gift and are not tax-deductible.")],
      },
      {
        heading: "Contact",
        blocks: [p("Questions about these terms: ", email, ".")],
      },
    ],
  },

  privacy: {
    slug: "privacy",
    title: "Privacy",
    updated: "28 November 2026",
    draft: true,
    sections: [
      {
        blocks: [p("Your rides stay on your phone, unless you turn on Sync or ride comparison (both below). We keep only what the website and the community features need, and this page says exactly what that is.")],
      },
      {
        heading: "What stays on your device",
        blocks: [
          ul(
            ["Your ride log and recorded tracks (unless you turn on Sync, below, or ride comparison, below, which uploads a small summary of each ride, never the track)."],
            ["Your ride journal: notes, photos and voice notes (unless you turn on Sync, below, which syncs the notes, and photo sync, which syncs the photos and voice notes)."],
            ["Your to-dos and reminders."],
            ["Your trip plans and the places on them, with the names you give them."],
            ["Your documents, document photos and emergency contacts (unless you turn on Sync, below; document photos travel only with photo sync)."],
            ["Backups you export, which are one encrypted file only you hold."],
          ),
          p('Apart from Sync and ride comparison (both below), none of this is sent to us. You can erase it in the app under You, "Erase all my data". If you choose to submit a ride as a trail, that submission is sent to us, including the route and the times you rode it (see below). The names of your trip places are left out of it.'),
        ],
      },
      {
        heading: "Syncing between your phones",
        blocks: [
          p("Sync is off until you turn it on (under You, \"Backup & Sync\"). When it is on, a copy of your rides with their routes, your trips with their places, your to-dos, journal notes, fuel prices, bike, Home and Work, settings, badges, and your licence, vehicle, medical, emergency contact and document details is kept in your account on our servers so that your other phones get them. Backups are not synced."),
          p("Photos, voice notes and document photos are synced only if you also turn on \"Sync photos and voice notes\" on the Sync screen. It is off until you do, on each phone separately, and can be limited to Wi-Fi. They are encrypted on your phone in the same way as everything else, large photos are sent as a smaller copy, and the originals stay on your phone. There is room for 100 MB per rider."),
          p("The copy is end-to-end encrypted: it is locked on your phone with a key that only your passphrase or your recovery code opens. We store that key only in its locked form, and we never receive your passphrase or recovery code, so we cannot read what you sync. Choose a passphrase that is hard to guess."),
          p("What we can still see:"),
          ul(
            ["which kinds of item you sync (for example rides, to-dos or medical details) and how many of each;"],
            ["the size of each item and of each route, photo and voice file;"],
            ["when items were sent, changed or deleted;"],
            ["an identifier for each of your phones that syncs, and which phone sent each item."],
          ),
          p("When you delete a synced item, we keep its encrypted copy, and any photo or voice file with it, for 30 days and then remove them. Turning photo sync off stops sending and fetching; files already sent stay in your cloud copy. You can delete the whole cloud copy on the Sync screen at any time, and \"Erase all my data\" (while online) or deleting your account removes it too."),
          p("If you lose both your passphrase and your recovery code, nobody can open the cloud copy, including us. Only the cloud copy is lost: what is on your phones stays, and you can start a new copy."),
          p("If you turned Sync on in an earlier version of the app: until you update it by choosing a passphrase, your synced rides, trips and to-dos are not end-to-end encrypted, and we could read them. After you do, and everything has moved to the encrypted copy, the old copy stops being used and is deleted about 7 days later."),
        ],
      },
      {
        heading: "Motion and activity",
        blocks: [
          p("The app uses your phone's motion sensors during a ride, and while an unfinished ride waits to be saved, to tell riding from standing still and walking. If you allow motion and activity access, it also reads your step count and the phone's own estimate of whether you are still, walking or in a vehicle, including the last few minutes of it. This is processed on your phone and is never uploaded or stored. The one exception is a developer motion trace, off unless you turn it on: it keeps the latest ride's motion readings and positions on your phone, and they leave it only if you share the file."),
        ],
      },
      {
        heading: "What we store if you sign in or join the community",
        blocks: [
          ul(
            ["Your email address and display name."],
            ["Your profile picture and bike, if you add them."],
            ["Trails you save."],
            ["Trails, photos and GPX files you submit, and the comments, questions and club posts you write."],
            ["Your club membership and join requests."],
            ["Your rider profile choices: whether you are listed publicly, your short bio, and, if you choose to say so, that you ride as a woman (used only to join women-only clubs, never shown)."],
            ["A scrambled (hashed) form of your network address and device, used to limit abuse, keep you signed in, and keep a record of moderator actions."],
          ),
          p("Apart from what is inside a synced copy, and the trails and files you send us, we do not store your precise location. Location data is removed from the photo copies shown on the site. We keep your original upload privately, so it still contains whatever your camera recorded."),
        ],
      },
      {
        heading: "Phone numbers",
        blocks: [
          p("If you ask to join a club, or offer your number to another rider, the number is stored encrypted. Only the club admins you asked, or the rider you offered it to, can see it. A number you give with a club join request is deleted automatically 7 days after the admins decide. A number you offer to another rider is deleted automatically when its time limit passes."),
        ],
      },
      {
        heading: "Your location",
        blocks: [
          p('"Near me" uses your approximate position, rounded to about 1 km, only to find trails close to you. On the website it sits in a short-lived cookie that expires after 30 minutes. We do not save it to your account or our logs. The clock in the website footer shows the time where you are; its place name comes from the approximate location your hosting provider reports for that request, or from your browser\'s time zone, and we do not store it.'),
        ],
      },
      {
        heading: "Place search and directions",
        blocks: [
          p("These go from the app straight to free services built on OpenStreetMap data, which see your network address and what is listed here. When you search for a place, what you type and the position the search starts from (the place on the map you are working with, your location, or your Home) go to Photon, run by komoot. For directions, the start (often where you are), any places on the way and the destination go to routing servers at openstreetmap.de, run by FOSSGIS; the app also asks for the roads between a trip day's places when you start it. Where a region you downloaded can work out a route on the phone, that request is not sent. To show road distances to trails near you, your position and the trail starts go to project-osrm.org or openstreetmap.de."),
        ],
      },
      {
        heading: "Route links from older versions",
        blocks: [
          p("Earlier versions of the app could share a route or a ride as a link. New links can no longer be made. A link made before holds the route's name, line and named points on our servers, and anyone who has the link can see them until you stop it in the app under You, Privacy, or delete your account."),
        ],
      },
      {
        heading: "Ride comparison (optional, off by default)",
        blocks: [
          p("If you turn this on in the app under You, Privacy, we store one small summary per ride: the day, the distance, the duration, a grid square about 100 km wide, an optional bike type and a random reference. Never the route, a coordinate or the time of day. We use it to show you how your month compares with other riders in your square, and only when at least 20 riders are in it. Turn it off and your summaries are deleted; deleting your account deletes them too."),
        ],
      },
      {
        heading: "Usage statistics",
        blocks: [
          p("To learn which parts of Moto Trails are used, the website and the app count anonymous events: which page or screen was opened, that a ride was started or finished (its distance rounded to a kilometre and its length to five minutes), and which trail, region or Fix it guide was opened. They never include your name, email, rides, routes or location, and we do not look up where you are from your network address. The app uses a random number kept on your phone; the website keeps nothing on your device. You can turn this off in the app under You, Others."),
          p("On the website we record how a small share of visits to public pages move around the page (scrolls, clicks and page changes) to find what is confusing. Anything typed, your name and email, maps and your approximate place are hidden in these recordings, and account, sign-in, contribution and shared-link pages are never recorded."),
        ],
      },
      {
        heading: "Your country",
        blocks: [
          p("The website uses the country your network address appears to be in, as told to us by our host, to choose which country's trails to show first. We do not store it. You can change the country at any time, and your choice is kept in a cookie on your device. The app uses your phone's region, or your position if you allow it, for the same purpose, and keeps your choice on the phone."),
          p("If you ask to be told when Moto Trails opens in a country that is coming soon, we store your email address and that country, and use them only to send you one email about it. Write to us to have it removed."),
        ],
      },
      {
        heading: "Who sees what",
        blocks: [
          p("Your display name appears as credit on trails you contribute. Your email address is never shown publicly. Moderators see your submissions and the permission contacts and evidence you provide. Members of a club see each other's names, pictures and bikes."),
        ],
      },
      {
        heading: "Companies that help us run this",
        blocks: [
          ul(
            ["Vercel hosts the website and its service."],
            ["Supabase hosts our database."],
            ["Cloudflare R2 stores photos, GPX files and synced ride routes, trip lines, photos and voice notes."],
            ["Resend sends your sign-in email links."],
            ["PostHog (in the EU) receives the anonymous usage statistics and website recordings described above."],
            ["OpenStreetMap supplies the map tiles and MapLibre's font server supplies map lettering. They see which map area your device asks for."],
          ),
          p("They handle data only to provide that service. We do not sell your data or use it for advertising."),
        ],
      },
      {
        heading: "Cookies",
        blocks: [p('The website uses three functional cookies: one keeps you signed in, one remembers "near me" for 30 minutes, and one remembers the country you chose for up to a year. There are no advertising or tracking cookies, and usage statistics use none.')],
      },
      {
        heading: "Your choices",
        blocks: [
          p("You can change your display name and sign out everywhere on your account page. You can export or erase your on-device data in the app. You can delete your account and the personal data tied to it from your account page on the website, or in the app under You, \"Delete account\". Trails you submitted that were published stay for other riders with your name removed, and problem reports you filed stay as from a \"Former rider\". If you cannot sign in, email ", email, " and we will delete it for you."),
        ],
      },
      {
        heading: "Your rights",
        blocks: [
          p("Wherever you live, you can ask us for a copy of the personal data we hold about you, to correct it, or to delete it, and you can delete your account yourself as described above. Depending on where you live (for example under the GDPR and UK GDPR, India's Digital Personal Data Protection Act, or California's CCPA) you may have further rights, such as objecting to how data is used or complaining to your data protection authority. We do not sell personal data. Write to us at ", email, " and we will answer."),
          p("Our service providers listed above may store or process data in countries other than yours."),
        ],
      },
      {
        heading: "Contact",
        blocks: [p("Privacy questions: ", email, ".")],
      },
      {
        heading: "Changes",
        blocks: [p("If this changes in a way that matters, we will say so here and update the date.")],
      },
    ],
  },
};

/** Finds a legal page by slug, or undefined for a slug that is not one. */
export function getLegalDoc(slug: string): LegalDoc | undefined {
  return (LEGAL_SLUGS as readonly string[]).includes(slug) ? legalDocs[slug as LegalSlug] : undefined;
}

/** `v1.2.3`, or `v0.0.0` when the app cannot tell its own version. */
export function versionLabel(version?: string | null): string {
  const v = version?.trim();
  return `v${v ? v : "0.0.0"}`;
}

const plain = (parts: Part[]) => parts.map((x) => (typeof x === "string" ? x : x.text)).join("");

/** Every heading and paragraph as one string, for tests and search. */
export function docText(doc: LegalDoc): string {
  return doc.sections
    .flatMap((s) => [s.heading ?? "", ...s.blocks.flatMap((b) => ("p" in b ? [plain(b.p)] : b.ul.map(plain)))])
    .filter(Boolean)
    .join(" ");
}
