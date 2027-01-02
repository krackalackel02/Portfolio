# Site copy: draft for review

Status: draft, not approved. Paul picks A or B (or edits) for each item. Once approved, the chosen lines move into `content/site.yaml`, the content files and the page templates.

Tone: white page, monospace wordmark, few words. Short sentences. No "capturing moments", no "passionate", no "storytelling". The photos carry it.

Placeholder key:

- `[venue]`, `[city]`: not known yet. Fill them in or delete the clause.
- `[optional: …]`: a fact that would help if true. Delete it if not.
- `[to confirm]`: a policy decision Paul needs to make.

---

## 1. Wordmark (header)

- **A:** `paul kallarackel`. Lowercase, monospace, nothing else. Quiet and editorial.
- **B:** `PAUL KALLARACKEL / photographs`. Full name in caps, with a small descriptor on the same baseline, lighter weight.

Recommendation: A. The name at a large size in monospace is enough, and lowercase keeps it from shouting.

---

## 2. Homepage hero (over a full-bleed concert photo)

Spec §7: the name, one welcome line, one Enter button to `/gallery`.

**Welcome line**

- **A:** `hello. i'm paul. i photograph live music, mostly from the crowd, on a camera that fits in a pocket.` (20 words)
- **B:** `Hi, I'm Paul. Concerts, close up, on a small camera.` (10 words)

**Enter button** (it also starts the music, so it should read as an invitation, not a command)

- **A:** `Enter`
- **B:** `See the work`

Recommendation: line A with button A. The line says who, what and how in one breath. "Enter" matches the spec and stays out of the way.

---

## 3. Tagline (optional, for `<title>`, the Open Graph description and maybe under the wordmark)

- **A:** `Live music, up close.`
- **B:** `Concert photographs by Paul Kallarackel.`

---

## 4. Short bio (50–80 words)

Used in `content/site.yaml` `bio` and at the top of /about.

- **A (55 words):**
  Paul Kallarackel photographs live music. He works from the crowd with a Sony RX100 VII, a compact camera small enough to go unnoticed, which keeps him close to the stage and close to the people around him. He started in November 2026 with a walk through street art, and moved to concerts within weeks. [optional: Based in [city].]

- **B (53 words):**
  I photograph concerts, whoever happens to be on. I shoot on a Sony RX100 VII, a pocket camera, so I can stay in the crowd rather than behind a barrier. My first photos were of street art, in November 2026. The gigs came soon after, and they stuck. This is everything so far.

Note: A is third person (reads well for press and licensing). B is first person (warmer, matches the hero). Pick one voice and use it site-wide.

---

## 5. About text (150–250 words)

Spec §7 says /about has bio, about text, and exhibitions and press as a list. (See Notes: the brief mentions a portrait on a bench at a street-art museum, but the spec currently says "No portrait".)

- **A (first person, 178 words):**
  I started taking photographs in November 2026. The first afternoon was spent in a street-art museum, pointing a small camera at walls that other people had spent weeks on. The photo on this page was taken at a street-art museum. [to confirm: if it was that first day, say so.]

  A few weeks later I took the same camera to a gig, and that was it.

  I shoot on a Sony RX100 VII. It is a compact, not a professional body, and that is the point. It goes where a bigger camera is not allowed, it does not draw attention, and it lets me stay in the crowd with everyone else. Most of what you see here was taken from the floor, not the pit.

  What I look for is simple: the second when the light hits right, the artist stops performing for a moment, or the room moves as one.

  Everything here is recent. The archive is small and growing with each show.

  If you would like a print, want to use a photo, or have a gig you think I should be at, get in touch.
  [optional: one sentence on where you're based or which scene you shoot most.]

- **B (third person, 154 words):**
  Paul Kallarackel is a concert photographer. He began in November 2026, first with street art, then, within a few weeks, with live music.

  He works with one camera, a Sony RX100 VII. It is small and quiet, which means he can shoot from inside the audience, where the sound is loudest and the light is least predictable. The pictures tend to sit close to the stage but never quite on it.

  He is interested in the in-between parts of a show: a look off to the side, a hand in a beam of light, the crowd before the drop. He would rather catch the moment just before something happens than the moment everyone else is filming.

  The work on this site was made in his first months with a camera. The archive is small on purpose, and new gigs are added as they happen.

  Paul is open to commissions, print sales and licensing. [optional: He is based in [city].]

**Exhibitions and press list:** empty at launch. Suggested empty-state line: `None yet.` Or hide the section until there is an entry. [to confirm]

---

## 6. Meta descriptions (≤155 characters) and `<title>` pattern

**`<title>` pattern**

- **A:** `<Page> · Paul Kallarackel` (home: `Paul Kallarackel · Concert photography`)
- **B:** `<Page> | Paul Kallarackel, photographer` (home: `Paul Kallarackel, photographer`)

Gig pages: `<Artist>, <date> · Paul Kallarackel`, e.g. `Swae Lee, 24 Nov 2026 · Paul Kallarackel`.
Artist pages: `<Artist> · Paul Kallarackel`.

**Descriptions** (character counts include spaces)

| Page      | A                                                                                                            | B                                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Home      | Concert photography by Paul Kallarackel. Live music, shot from the crowd on a compact camera. (93)           | Paul Kallarackel photographs live music. See the gigs, order prints or get in touch. (84)                     |
| About     | About Paul Kallarackel: how he started in November 2026 and why he shoots concerts on a pocket camera. (102) | Who is behind the photos: Paul Kallarackel, a concert photographer working with a Sony RX100 VII. (97)        |
| Events    | Shows and dates, newest first, with links to the photos from each one. (70)                                  | Every gig and event Paul Kallarackel has photographed, newest first. (68)                                     |
| Gallery   | All series and gigs by Paul Kallarackel. Filter by year, location or type. (74)                              | Browse concert photographs by Paul Kallarackel, including Isaiah Falls, Swae Lee, Elmiene and EsDeeKid. (103) |
| Contact   | Commissions, prints, licensing or press: send Paul Kallarackel a short message. (79)                         | Get in touch about a commission, a print, a licence or a press request. (71)                                  |
| Licensing | How to license a photograph or order a print from Paul Kallarackel, in plain English. (85)                   | Using a photo or buying a print: how licences work and how to order. (68)                                     |

Gig page description (generated): `Photographs of <Artist> live, <d Mon yyyy>, by Paul Kallarackel.` Add `at [venue], [city]` once known.

Note: Gallery B names the artists, which helps search but needs updating as gigs are added. A never goes stale.

---

## 7. Gallery page

**Intro line (optional)**

- **A:** `Every show so far.`
- **B:** `Gigs and series, newest first.`

**Live region (filter result count)**

Spec example is "Showing 4 series". Because the grid mixes gigs and series, a neutral noun reads better when both are present.

- **A (neutral noun):**
  - 0: `No results. Clear the filters to see everything.`
  - 1: `Showing 1 result`
  - n: `Showing 4 results`
- **B (follows the spec's wording):**
  - 0: `Nothing matches these filters.`
  - 1: `Showing 1 series`
  - n: `Showing 4 series` ("series" is the same in singular and plural, which keeps the code simple)

Filter group labels: `Year`, `Location`, `Type`. Type buttons: `All`, `Gigs`, `Series`. Clear button: `Clear filters`.

---

## 8. Gig page descriptions (one option each, for Paul to edit)

General mood only. Nothing here says what the venue looked like or where it was.

- **Isaiah Falls, 12 Nov 2026:**
  `Isaiah Falls at [venue], [city]. Soft, slow light for a soft, slow set, and a room that listened.`
- **Swae Lee, 24 Nov 2026:**
  `Swae Lee at [venue], [city]. Big hooks, a crowd that knew every word, and light that never sat still.`
- **Elmiene, 29 Nov 2026:**
  `Elmiene at [venue], [city]. A quieter night: warm light, long notes, and very little between the stage and the room.`
- **EsDeeKid, 30 Nov 2026:**
  `EsDeeKid at [venue], [city]. Fast, loud and close. Most of these were taken mid-jump.`

Paul: each line guesses at the mood. Change anything that doesn't match what the night was like.

---

## 9. Events page intro (optional)

- **A:** `Where I've been with a camera. Newest first.`
- **B:** `Shows and dates. Each one links to its photographs.`

Empty state (if ever needed): `No events yet.`

---

## 10. Contact page

**Heading:** `Contact`

**Intro line**

- **A:** `Commissions, prints, licences, press, or just a hello. Keep it short; I'll reply by email.`
- **B:** `Have a gig, a print or a photo in mind? Send a note and I'll get back to you.`

**Fields**

| Field           | Label              | Help text                                                              |
| --------------- | ------------------ | ---------------------------------------------------------------------- |
| Name            | `Name (optional)`  | none                                                                   |
| Email           | `Email`            | `So I can reply. It's not shared or stored.`                           |
| Enquiry type    | `What's it about?` | none. Options: `Commission`, `Print sale`, `Licence`, `Press`, `Other` |
| Message         | `Message`          | `Up to 500 characters.`                                                |
| Submit          | `Send message`     | none                                                                   |
| Turnstile label | `Security check`   | none                                                                   |

Required fields are marked in the label text rather than by an asterisk alone, e.g. the email label can read `Email (required)` if Paul prefers explicit marking. [to confirm]

Live character counter (announced only within 50 of the limit): `48 characters left` / `1 character left` / `0 characters left`.

**Success message**

- **A:** `Thanks, your message is on its way. I'll reply to the email you gave.`
- **B:** `Sent. Thank you. You'll hear back by email.`

**Error messages**

| Case                                   | Text                                                                                                           |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Email missing                          | `Enter your email address so I can reply.`                                                                     |
| Email invalid                          | `Enter an email address in the format name@example.com.`                                                       |
| Message missing                        | `Write a short message.`                                                                                       |
| Message too long                       | `Your message is over 500 characters. Shorten it by <n> characters.`                                           |
| Rate limited (429)                     | `You've sent a few messages in a short time. Please try again in an hour, or email hello@paulkallarackel.com.` |
| Generic failure                        | `Something went wrong and your message wasn't sent. Please try again, or email hello@paulkallarackel.com.`     |
| Turnstile failed / didn't load         | `The security check didn't work. Please try again, or email hello@paulkallarackel.com.`                        |
| Error summary (top of form, on submit) | `There is a problem with the form. Check the highlighted fields.`                                              |

**Privacy line (under the form)**

- **A:** `Your message is used only to reply to you. Nothing is stored.`
- **B:** `Messages go straight to my inbox and are used only to reply. Nothing is kept on this site.`

**Email-link fallback**

- **A:** `Prefer email? Write to hello@paulkallarackel.com.` (the address is the link text)
- **B:** `You can also email me directly at hello@paulkallarackel.com.`

**No-JavaScript confirmation page** (returned by the Worker): heading `Message sent`, line = success message, link `Back to the portfolio`. Error page: heading `Message not sent`, line = the matching error, link `Back to the contact form`.

---

## 11. Licensing page

Plain English, not legal advice. Three short sections.

**Intro**

- **A:** `All photographs on this site are by Paul Kallarackel, who keeps the copyright. Here's how you can use them, and how to buy a print.`
- **B:** `The photos here are mine. You're welcome to ask about using one or owning one. This page explains how.`

**How images may be used**
You can look, and you can share a link to any page. Downloads offered on the site are for personal use only, such as a phone wallpaper or a private print at home. Anything else needs a licence first: posting a photo on your own channels, using it in press, on merchandise, on a poster or in advertising. Please credit `Paul Kallarackel` and link back when a licence allows it. [to confirm: whether personal downloads are allowed at all, and whether artists featured in a photo may repost with credit without asking]
Link: `Ask about using a photo` → `/contact?type=licence`

**How licences are granted**
Send the photo (a link to it is fine), where it will appear, for how long, and whether it's commercial. I'll reply with terms and a price. A licence is agreed in writing by email before the photo is used. [to confirm: pricing approach, e.g. per use or quoted each time; editorial vs commercial rates; whether exclusivity is offered]
Link: `Request a licence for a photo` → `/contact?type=licence`

**How to order prints**
Prints are made to order. Tell me which photo you'd like and roughly what size, and I'll confirm the options, price and delivery. [to confirm: sizes, paper, printer or lab, framed or unframed, edition size or open, shipping regions, price range]
Link: `Order a print` → `/contact?type=print`

Footer note for the page: `Questions about anything here? Get in touch through the contact page.` (link text: `contact page` → `/contact`)

---

## 12. 404 page

- **A:**
  Heading: `Nothing here.`
  Line: `This page doesn't exist, or it moved.`
  Links: `Go to the gallery` → `/gallery`, `Go to the home page` → `/`
- **B:**
  Heading: `Page not found`
  Line: `The link may be old, or there may be a typo in the address.`
  Links: `Browse the gallery` → `/gallery`, `Back to the home page` → `/`

---

## 13. Footer

**Copyright**

- **A:** `© 2027 Paul Kallarackel. All rights reserved.`
- **B:** `© 2026–2027 Paul Kallarackel. Photographs may not be used without permission.` (the range covers the first photos from November 2026)

**Privacy line**

- **A:** `This site uses Cloudflare Web Analytics, which sets no cookies and doesn't track you across sites.`
- **B:** `No cookies. Visits are counted anonymously with Cloudflare Web Analytics.`

**Link labels**

- `Licensing` → `/licensing`
- `Contact` → `/contact`
- `Instagram (kalla.snaps)` → `https://instagram.com/kalla.snaps`. Descriptive text so it's clear where it goes. (If shown in the footer or the About page; the spec lists social links in `site.yaml` but doesn't place them.) [to confirm]
- Version label: `v1.0.0` (dev: `v1.0.0-dev.<sha>`). Optional prefix: `Version 1.0.0`.
- Theme toggle (names the next mode): `Switch to dark mode` / `Switch to light mode`. Visible text can be shorter: `Dark` / `Light`.

**Main navigation** (fixed by spec): `About me`, `Events`, `Gallery`, `Contact`. Skip link: `Skip to content`.

---

## 14. Music player strings (spec §8, checked)

| String                                | Text                                                                                            | Check                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Collapsed button, accessible name     | `Music: show player`                                                                            | matches spec; `aria-expanded="false"`                                 |
| Expanded bar, accessible name         | `Music player`                                                                                  | matches spec; `aria-expanded="true"`                                  |
| Expanded info line                    | `Full tracks play when you're signed in to Spotify; otherwise you'll hear a 30-second preview.` | matches spec, fits about two lines at 320px in a small monospace size |
| Paused state when playback is refused | `Play`                                                                                          | matches spec; no error shown                                          |
| Play/pause button names               | `Play` / `Pause`                                                                                |                                                                       |
| Next button                           | `Next track`                                                                                    |                                                                       |
| Collapse button                       | `Hide player`                                                                                   |                                                                       |
| Open in Spotify link                  | `Open "<track title>" in Spotify`                                                               | descriptive link text                                                 |
| Iframe title                          | `Spotify player: <track title>`                                                                 | matches spec                                                          |
| Fallback when the API fails           | `Listen to "<track title>" on Spotify`                                                          |                                                                       |

Optional tighter version of the info line if it wraps badly on mobile: `Sign in to Spotify for full tracks. Otherwise, 30-second previews.` Only if the spec is updated to match. [to confirm]

---

## 15. Notes for Paul

**Decisions**

1. Voice: first person ("I") or third person ("Paul"). This drives the bio, About, contact and licensing copy.
2. Wordmark: lowercase name (A) or caps with descriptor (B).
3. Portrait on /about: the brief says there's a photo of you on a bench at a street-art museum, but spec §7 says "/about: … No portrait." Confirm and the spec will be updated to match.
4. Exhibitions and press list: show `None yet.` or hide until there's an entry.
5. Gallery count wording: `results` (A) or `series` (B).
6. Copyright: single year or `2026–2027` range.
7. Instagram link: where it appears (footer, About, or both).
8. Required-field marking on the contact form: `(optional)` on name only, or also `(required)` on email.

**Placeholders to fill**

- `[venue]` and `[city]` for each gig: Isaiah Falls (12 Nov 2026), Swae Lee (24 Nov 2026), Elmiene (29 Nov 2026), EsDeeKid (30 Nov 2026). These are also required fields in the gig YAML (`venue`, `city`).
- Gig descriptions (§8): confirm or rewrite the mood of each night.
- `[optional: Based in [city].]` in the bio and About text: add or delete.
- `[optional: …]` sentence at the end of About A.
- Licensing `[to confirm]` items: personal-use downloads, artist reposts, licence pricing approach, editorial vs commercial, exclusivity, print sizes, paper, lab, framing, edition size, shipping regions, price range.
- Music info line: keep the spec wording or approve the shorter variant.

**Facts used (please check they're right)**

- Started photographing in November 2026; first outing was street art.
- Camera: Sony RX100 VII (the only gear named anywhere).
- Shoots mostly from the crowd rather than a photo pit. (Remove this if it isn't true; it appears in the hero A, bio and About.)
- Instagram: `kalla.snaps`. Email: `hello@paulkallarackel.com`.
