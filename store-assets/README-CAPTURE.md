# Store assets — status and capture checklist

## Status (v2.3)

**The screenshots in this folder are real captures of the running app.** They are
produced by the `Store Screenshots` GitHub Actions workflow
(`.github/workflows/store-screenshots.yml`), which builds the debug APK, boots an
Android emulator, drives the real WebView DOM over the Chrome DevTools protocol
(`tools/store_shots.py`), and captures one screenshot per surface. The older
invented mock-ups ("Pair a device", "Location sharing", a stock photo of a child,
…), which contradicted the shipped app and would have got the listing rejected,
have been deleted.

| File | Screen shown |
| --- | --- |
| `kidguard-phone-01-protection-center.png` | Protection Center, apps tab, real installed-app list (18 installed / 0 blocked) |
| `kidguard-phone-02-blocked-apps.png` | same list after blocking two apps (2 blocked) — proves blocking works |
| `kidguard-phone-03-schedules.png` | a created bedtime schedule with window chip (`21:30–06:30`) |
| `kidguard-phone-04-web-filter.png` | web filtering categories, SafeSearch / adult content forced on |
| `kidguard-phone-05-parent-gate.png` | parent gate: biometric + PIN, with the KDF parameters shown |

All five are 1081x2140 (aspect 1.98:1), 24-bit PNG with no alpha channel —
inside Play's accepted range (short side ≥ 320, long side ≤ 3840, long side ≤
2× short side, no transparency). The capture script re-encodes every shot to
24-bit RGB and refuses to pass anything Play would reject, so a red run means a
genuinely unusable asset rather than a silent bad upload.

## How to (re)capture

Run the **Store Screenshots** workflow from the Actions tab
(`workflow_dispatch`). It is manual because it boots an emulator (~4 minutes) and
produces an artifact, not a release. Download the `store-screenshots` artifact
and drop the files here. The workflow never ships anything: the debug APK it
builds is discarded with the runner.

To capture on a physical device instead, install the release APK and drive each
surface, then run `capture.py` (the same Play validation rules). Capture at the
device's native resolution with no device frame, no fake ratings, no store
badges, no child imagery, and all shots in one batch so the status-bar clock
does not jump between them.

## Feature graphic / icon

- `kidguard-icon-512.png` — 512x512, verify no transparent margin Play will crop.
- `kidguard-feature-graphic-1024x500.png` — 1024x500, no ranking claims, legible
  at thumbnail size. (`kidguard-feature-graphic.png` is the larger source it was
  cropped from.)

## Play Console text

See `PLAY-LISTING-COPY.md` for ar/fr/en name, short/full description, keywords
and the forbidden-claims list. See
`kidguard-research-implementation/PLAY-CONSOLE-DISCLOSURES.md` for the
Accessibility demo-video script and App content declarations.

## Published privacy policy

`https://toufikben.github.io/KidGuard-core-dz-ultimate-/privacy/`

Served from `docs/privacy/index.html` by GitHub Pages. Re-publish by editing
`privacy-policy.html` and copying it over that path.
