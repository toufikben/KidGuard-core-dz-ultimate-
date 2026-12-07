# Store assets — status and capture checklist

## Status (v2.3)

**The four screenshots in this folder are not screenshots of KidGuard.** They are
invented mock-ups, and they contradict the shipped app in ways that would get the
listing rejected:

| Mock-up shows | The app actually |
| --- | --- |
| "Pair a device" | has no pairing, no account, no sync |
| "Location sharing" toggle, ON | never shares location off-device |
| "Home" as the root screen | opens on Protection Center (`مركز الحماية`) |
| English UI | defaults to Arabic |
| A photograph of a child | is for an 18+ parent audience, no child imagery |
| "Maya", battery 84% | has no child profile or battery readout |

Two of them (`-01-dashboard`, `-03-geofence`) carry a stock photo of a real
child. Play treats imagery of a child in a parental-control listing as a
targeting problem, and the listing copy itself (line 109 of
`PLAY-LISTING-COPY.md`) already forbids it. **Do not upload them.**

`kidguard-feature-graphic-1024x500.png` is real artwork and is correctly sized;
the older 2688x1152 file is kept only as the source it was cropped from.

## How to capture the real ones

Build and install the release APK from GitHub Actions, then drive the app to each
surface and run `capture.py`, which refuses anything Play would reject (alpha,
wrong aspect, short side under 320).

Required captures, in the order the listing should show them:

1. `01-protection-center` — the default screen. The app list filled with real
   installed apps, the "116 installed / 0 blocked" counters, and the mode switch.
   This is the screen that proves the core feature.
2. `02-block-action` — the same list after blocking one app, with the blocked
   column now non-empty. Shows the blocking actually happens.
3. `03-schedules` — a bedtime schedule with its window chip and the behaviour
   selector (all four options now translated).
4. `04-web-filter` — SafeSearch on, blocked-domain list visible.
5. `05-gate` — accessibility status, protection signals card, Device Admin card.
6. `06-map` — map with a safe zone and the last reliable location plus its age.

Capture at the device's native resolution (this one is 720x1604, which is inside
Play's accepted range) with no device frame, no fake ratings, no store badges, no
child imagery. Reset the clock mismatch: all captures in one batch, so the status
bar time does not jump between them.

## Feature graphic / icon

- `kidguard-icon-512.png` — 512x512, verify no transparent margin Play will crop.
- `kidguard-feature-graphic-1024x500.png` — 1024x500, no ranking claims, legible
  at thumbnail size.

## Play Console text

See `PLAY-LISTING-COPY.md` for ar/fr/en name, short/full description, keywords
and the forbidden-claims list. See
`kidguard-research-implementation/PLAY-CONSOLE-DISCLOSURES.md` for the
Accessibility demo-video script and App content declarations.

## Published privacy policy

`https://toufikben.github.io/KidGuard-core-dz-ultimate-/privacy/`

Served from `docs/privacy/index.html` by GitHub Pages. Re-publish by editing
`privacy-policy.html` and copying it over that path.
