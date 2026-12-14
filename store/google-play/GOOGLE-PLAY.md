# Putting Anchor Mate on Google Play

Everything to copy and paste is in this file; images are in this folder. Things only you can do
are marked **You** (Google requires the account owner to do them).

## Where things stand (14 December 2026)

| | Status |
| --- | --- |
| Signed upload file (`.aab`) | **Ready.** GitHub → Actions → *Android release build*, run #36 (version 1.0.0, build 36, from `main` on 14 Dec 2026, includes the updated privacy and terms text), artifact `anchor-mate-1.0.0-36`. Signed with your upload key (the signing secrets are set). |
| Android target | Android 16 (API 36), min Android 7 (API 24): meets Google Play's target level rule. |
| Privacy policy page | **Live:** <https://woyal66.github.io/giant-cactus-cobalt-lagoon/privacy.html> (updated 14 Dec for bar reports, wave buoys and route following). |
| Terms of use | Live: <https://woyal66.github.io/giant-cactus-cobalt-lagoon/terms.html> (now with rules for shared content, which Google requires for apps where users share content). |
| App icon 512 × 512 | `icon-512.png` |
| Feature graphic 1024 × 500 | `feature-graphic-1024x500.png` |
| Phone screenshots (8, 1080 × 1920) | `screenshots/01…08` (real Queensland aerial and Sentinel-2 photos and real tides; the wind and wave numbers are a sample forecast) |
| Store listing text, App content answers | Below, ready to paste |
| Play Console account, fee, identity check, declarations, testers, submit | **You** (steps 1 and 3–6) |

> **Check your contact email.** The privacy page and the terms show `podbrew.pro@google.com`,
> but the terms' link sends to `podbrew.pro@gmail.com`. One of them is a typo: fix it in
> `site/privacy.html`, `site/terms.html` (and anywhere else it appears) before you submit —
> Google writes to this address and users see it on the store.

---

## Step 1 — Google Play developer account (**You**, about 1 hour plus Google's checks)

1. Go to <https://play.google.com/console/signup> and sign up as an **individual**.
2. Pay the one-off US$25 fee and accept the Developer Distribution Agreement.
3. Verify your identity (Google asks for ID) and a phone number. This can take a few days.

> **New personal accounts must run a closed test first:** at least **12 testers who stay
> opted in for 14 days in a row** before you can apply for production. Line up 12 or more
> boating friends with Android phones (each needs a Google account). Step 5.

## Step 2 — Satellite photos (already working; a key is optional)

The store build shows only photo sources it is licensed to use. Without any key it uses the free
government aerial photos (sharp, for Queensland, NSW, New Zealand and the USA) and the Sentinel-2
2016 mosaic everywhere else. That's enough to launch.

Optional, for sharper photos outside those areas: an ArcGIS Location Platform key
(<https://location.arcgis.com/sign-up/>, *Basemaps* access) or a MapTiler key
(<https://cloud.maptiler.com>), added as the GitHub secret `VITE_ESRI_KEY` or `VITE_MAPTILER_KEY`,
then run the build again.

## Step 3 — Create the app in Play Console (**You**)

**Create app** → App name *Anchor Mate* → Default language *English (Australia)* → App →
**Free** → tick the declarations (developer programme policies, US export laws) → Create.

### Main store listing (Grow users → Store presence → Main store listing)

- **App name (30 max):** `Anchor Mate`
- **Short description (80 max, this is 78):**
  `Anchor drag alarm, reef track guide, bar crossings, fishing times and weather.`
- **Full description:** copy the block below (about 2,400 characters of the 4,000 allowed).
- **App icon:** `icon-512.png`
- **Feature graphic:** `feature-graphic-1024x500.png`
- **Phone screenshots:** `screenshots/01-anchor-watch.png` … `08-map-menu.png` (all 8, in order).
  Tablet screenshots are optional; skip them for now.
- **App category:** Maps & Navigation. **Tags:** Boating, Navigation, Weather (pick what's offered).
- **Contact details:** your support email (see the email note above). Website (optional):
  `https://woyal66.github.io/giant-cactus-cobalt-lagoon/`

Full description:

```
Anchor Mate keeps watch while you sleep and guides you into the reef.

ANCHOR WATCH
• Set the anchor and swing circle on a satellite photo, or draw your own boundary.
• Loud drag alarm that keeps watching with the screen locked.
• GPS-lost alarm, so a dead fix never fails silently.
• Swing trail, time on watch, wind and next tide at a glance.
• Second-phone alarm: pair another phone to get the alarm in the cabin or ashore.

REEF PILOTAGE
• Sharp government aerial photos (Queensland, NSW) and Sentinel-2 everywhere else.
• Draw a safe track into a lagoon, save it with the area for offline, then follow it:
  the next mark, turns called before they come, and distance off the line.
• Spoken prompts with the phone's own voice, and a big steering view for bright sun.
• Start from where you are: follow a track reversed to leave the anchorage.
• Reef outlines, Great Barrier Reef marine park zones and approximate seabed depth.

COASTAL BARS
• Queensland designated bars and NSW coastal bars on the chart.
• Crossing outlook from the tide, swell, wind and daylight: the run-out against the swell
  flagged, the last of the flood favoured.
• Nearest Queensland wave buoy, lifejacket rules, and other skippers' bar reports.
• The passage planner tells you when you'll reach a bar and if leaving earlier is better.

WEATHER AND PASSAGES
• Wind, gusts, waves, swell, current, tide, rain and storm risk, hour by hour.
• Weather map with moving wind, isobars, rain radar, cloud, waves and current.
• Compare forecast models (ECMWF, GFS, ICON, UKMO) to see how sure the forecast is.
• Passage planner for sail and power that picks the best time to leave.

FISHING TIMES
• The turns of the tide and first and last light, with the sea state, for the next three days.

OFFLINE
• Save a reef: photos, chart, depth, tides and weather, for when there's no signal.

ALSO
• Man-overboard mark with drift prediction and recovery steps.
• AIS ships with close-approach alarm (Signal K on the boat, or online AIS with your own key).
• Marine rescue log-on and due-back reminders.
• Moorings, ramps, fuel and shared anchorages.
• Large, clear text and a night look for older eyes and dark cockpits.

Free, no ads, no account. Your position stays on your phone unless you choose to share.

Anchor Mate is a lookout aid, not an official chart. Always keep a proper watch and check
the official forecast and local notices.
```

### App content (Policy and programmes → App content) — answers

- **Privacy policy:** `https://woyal66.github.io/giant-cactus-cobalt-lagoon/privacy.html`
- **Ads:** No, the app does not contain ads.
- **App access:** All functionality is available without special access (no login).
- **Content rating:** start the questionnaire, category **All other app types**. Answers:
  - Violence, fear, sexuality, language, controlled substances, gambling: **No**.
  - **Users can interact or exchange content: Yes** — users can share tracks, anchorages,
    places and coastal bar reports, which other users can see. (No chat or messaging.)
  - Shares the user's current location with other users: **No** (a shared anchorage or place
    is a spot the user chooses, not live location; Remote watch goes only to the user's own
    paired phones).
  - Digital purchases: **No**.
  Expected result: Everyone / PEGI 3, with an "Users interact" notice.
- **Target audience:** **18 and over** only. The app is not designed for children.
- **News app:** No. **Government app:** No. **Financial features:** none. **Health:** none.
- **Advertising ID:** the app does **not** use the advertising ID.
- **Data safety:**
  - Does the app collect or share any of the required user data types? **Yes.**
  - Is all collected data encrypted in transit? **Yes.**
  - Do you provide a way for users to request that their data is deleted? **Yes** — shared
    items can be removed in the app by the phone that shared them; everything else is only on
    the phone and is deleted by uninstalling. (There are no accounts.)
  - **Location → Precise location:** *Collected*. Purpose: **App functionality**.
    Optional? No (the chart needs it). Processed ephemerally? No.
    Explanation if asked: the map area and boat position are sent to weather, map and (if
    turned on) AIS services to fetch data for that area; a position is published only when the
    user taps Share on a track, anchorage or place.
  - **Personal info → Other info?** No. **App activity → Other user-generated content:**
    *Collected*, **Optional**, purpose **App functionality** — the comments and notes users
    choose to share (tracks, anchorages, places, bar reports). Shared with other users only by
    the user's own action.
  - Nothing else: no name, email, contacts, photos, messages, payments, app activity,
    device IDs, health or financial data.
- **Foreground service permissions:** the app uses a **Location** foreground service. Pick the
  task that matches *navigation / user-initiated location tracking* and describe it:
  > "Anchor drag alarm and navigation. While the user has set an anchor watch, is recording a
  > track or following a route, the app tracks the boat's position with the screen off and
  > sounds an alarm if the boat drags outside the swing circle, and gives steering cues on a
  > route. A notification shows the whole time and the service stops when the watch, recording
  > or route ends."

  Google asks for a short **video** (a phone screen recording is fine, 30–60 s): set an anchor
  watch, lock the phone, show the notification, unlock, stop the watch. Upload it to YouTube as
  *Unlisted* and paste the link. (**You**: it has to be filmed on your phone.)
- **Exact alarms:** the app does not depend on exact alarms (the notifications library asks
  for `SCHEDULE_EXACT_ALARM`; reminders still arrive without it). No declaration needed.
- **In-app purchases:** none. (The store build includes the Google Play Billing library from
  the old subscription code, but it never starts in the free app and nothing is sold.)

## Step 4 — Upload the build to a closed test (**You** press the buttons)

1. Download the `.aab`: GitHub → **Actions → Android release build → run #36** → Artifacts →
   `anchor-mate-1.0.0-36` (a zip; inside is `app-release.aab`).
2. Play Console → **Test and release → Testing → Closed testing → Create track** (or use
   *Alpha*) → **Create new release**.
3. Accept **Play App Signing** when asked (Google keeps the app signing key; your upload key
   only signs uploads).
4. Upload `app-release.aab`. Release name `1.0.0 (36)`. Release notes:

```
<en-AU>
First test version. Please try an overnight anchor watch with the screen locked, follow a track you've drawn, and check the weather and fishing tabs. Send me anything that looks wrong.
</en-AU>
```

5. **Countries:** Australia (add more later).
6. **Testers:** create an email list with your 12+ testers, save, and copy the **opt-in link**.
7. **Review release → Start rollout to Closed testing** (**You**: this is the submit button for
   the test; Google reviews it, usually within a few days).

## Step 5 — The 14-day closed test (**You**)

Send testers the opt-in link. At least 12 must stay opted in for 14 days in a row. Ask them to
actually use it (an overnight anchor watch is the best test) and send feedback. For fixes, run
the build again with a higher version (1.0.1 …) and upload it to the same test track.

## Step 6 — Production (**You**, after the 14 days)

**Dashboard → Apply for production** → answer Google's questions about the test →
once approved, **Production → Create new release** → add the same or a newer `.aab` →
countries: Australia to start → **Review release → Start rollout to Production**.
Google's review usually takes a few days.

---

## Before you upload: check on your own phone

Install the APK from the same run (`anchor-mate-1.0.0-36-phone-install-apk`) or the closed-test
link and check:

1. Anchor watch with the **screen locked**: walk away from a small circle, the alarm sounds.
2. The notification permission prompt appears on first watch, and the alarm sounds with
   the phone on silent (Android: the *Anchor and safety alarms* notification channel).
3. Satellite photos load (Queensland aerial photos take a few seconds per screen).
4. Top bar and bottom dock are clear of the status bar and gesture bar.
5. Save a reef offline, turn on aeroplane mode, and check photos, chart, depth and weather.
6. Follow a drawn track: spoken prompts play, the big steering view opens from the top bar.
7. Open a coastal bar card (e.g. Jumpinpin): the outlook, buoy reading and tide times show.
