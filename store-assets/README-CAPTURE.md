# Store assets — status and capture checklist

## Status (v1.6)
Current images in this folder were generated before the v1.6 UI redesign:
- `kidguard-screenshot-01-dashboard*.png/jpg`
- `kidguard-screenshot-02-alerts*`
- `kidguard-screenshot-03-geofence*`
- `kidguard-screenshot-04-settings*`

**Do not upload them as-is.** Stale screenshots are misleading metadata and a
common Play rejection cause. Regenerate after installing the v1.6 release build
from GitHub Actions on the connected device.

## Required captures (from the v1.6 build)
1. Protection Center → Apps tab with at least one managed app showing its icon
   and today's usage minutes.
2. Protection Center → App picker sheet open with several icons visible.
3. Protection Center → Web tab: SafeSearch on, blocked domain list visible.
4. Protection Center → Gate tab: accessibility status, "إشارات الحماية" card,
   optional Device Admin card.
5. Extra-time approval card with a pending request from the block screen.
6. Parent Dashboard → map + alerts (existing surfaces, verify no regressions).
7. Block screen (`BlockActivity`) showing app name, reason chip, and
   "طلب وقت إضافي من الوالد" button.

Capture with the connected device at 1080×1920, no device frames, no fake
ratings, no store badges, no child imagery. Confirm exact dimensions and file
limits in the Play Console upload form before submission (they change).

## Feature graphic / icon
- `kidguard-icon-512.png` — verify it is 512×512 and has no transparent
  margin that Play will crop.
- `kidguard-feature-graphic-1024x500.jpg` — verify text is legible at
  thumbnail size and contains no ranking claims.

## Play Console text
See `PLAY-LISTING-COPY.md` for ar/fr/en name, short/full description,
keywords, and the forbidden-claims list. See
`kidguard-research-implementation/PLAY-CONSOLE-DISCLOSURES.md` for the
Accessibility demo-video script and App content declarations.
