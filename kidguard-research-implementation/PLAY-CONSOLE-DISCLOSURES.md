# KidGuard — Play Console disclosures (required for this build)

Copy these texts verbatim into the store listing and the App content declarations.
They are not optional: the manifest uses `isMonitoringTool`, `AccessibilityService`,
`VpnService`, background location and a `specialUse` foreground service.

---

## 1. Target audience
- Select **18+ (Adults)** only.
- Do **not** select any children age band. KidGuard is bought and operated by the
  parent; the child's device is the monitored device, not the app user.
- Do not use child imagery or childlike wording in screenshots or the short
  description — Google may re-classify the audience regardless of your selection.

## 2. Store listing — monitoring disclosure (required by Stalkerware policy)
> KidGuard is a parental-control tool intended exclusively for parents to
> supervise their own minor children's devices. It is not a covert monitoring
> tool: it shows a permanent notification on the child's device, keeps a visible
> app icon, and never hides its activity. KidGuard cannot be used to monitor a
> spouse, partner, or any other adult, even with their consent. Google Play
> Protect may show a monitoring warning on the child's device — this is expected.

## 3. Store listing — Accessibility disclosure (required)
> **Accessibility Service:** With the parent's explicit permission, KidGuard uses
> Android's Accessibility API to detect when a restricted app is opened and show
> a block screen according to parent-defined rules (daily limits, allowed time
> windows, bedtime schedules). KidGuard reads only the name of the foreground
> app — it does **not** read screen text, messages, or passwords
> (`canRetrieveWindowContent=false`). The parent can disable the service at any
> time in Android Settings → Accessibility.

### Video requirement
Upload a 30–60s video showing:
1. The in-app Accessibility disclosure screen.
2. The parent tapping "I agree".
3. Android Settings → Accessibility → KidGuard toggle being enabled.
4. A blocked app opening and the block screen appearing.

## 4. Store listing — VPN disclosure (required)
> **Local VPN:** KidGuard creates a VPN connection that stays entirely on the
> device. It is used only to filter web domains (adult content, custom block
> lists, SafeSearch enforcement). No browsing history leaves the device and
> no remote tunnel is created. The parent can disable filtering at any time.

## 4b. Usage access disclosure (required)
> **Screen-time limits:** With the parent's permission, KidGuard reads the total
> daily foreground duration of each app from Android's UsageStats API. This is
> used only to enforce daily time limits the parent sets. KidGuard does not read
> individual app events, notifications, screen content, or browsing history,
> and this data never leaves the device. The parent can revoke access at any
> time in Android Settings → Apps → Special app access → Usage access.

## 5. Foreground service — specialUse
Console asks why `FOREGROUND_SERVICE_SPECIAL_USE` is needed. Answer:
> The app runs a single persistent foreground service that combines continuous
> location tracking for geofence safety with the local content-filtering VPN.
> Both features are the core parental-control functionality requested by the
> user and must remain active while the device is in use. A persistent, visible
> notification is always shown and the user can stop the service at any time.

## 6. App content declarations
| Declaration | Value |
|---|---|
| Accessibility API | Declared + video uploaded |
| VPN | Declared + store text above |
| Background location | Declared — "geofence safety alerts to parent" |
| `ACCESS_FINE_LOCATION` | Declared — coarse cannot resolve school/home geofences |
| Usage access (`PACKAGE_USAGE_STATS`) | Declared — "aggregate daily foreground duration per app for parent-set screen-time limits. No event-level history, no screen content, no sharing." Parent grants in Settings → Usage access via in-app button. |
| Device Admin | **Not** a Device Owner. Optional `force-lock` only, activated by the parent in Android's own dialog. No wipe-data, no password policy, no camera policy, no app suspension. Explain in the declaration: "parent-tapped on-device screen lock". **Risk note:** Play restricts `BIND_DEVICE_ADMIN` to enterprise/security use cases; if review objects, remove the receiver from the manifest — nothing else in the app depends on it. |
| Package visibility | No `QUERY_ALL_PACKAGES`. Install/removal detection uses the `PACKAGE_ADDED`/`PACKAGE_REMOVED` broadcast, which names a single package; no package enumeration. |
| Data safety | Location (device-only; only shared if the parent manually sends the prepared mail/SMS), App activity (UsageStats, local), Diagnostics (local). No Device ID, no FCM, no ads, no third-party SDK sharing. |

## 7. What must NOT appear in the listing
- "Uninstall-proof", "cannot be disabled", "hidden mode", "stealth".
- Any link to an APK outside Google Play with "more powerful" features
  (explicit Stalkerware-policy violation).
- Claims of reading messages, calls, or AI-based risk decisions.

## 9. v1.6 listing copy and privacy-policy alignment
- `store-assets/PLAY-LISTING-COPY.md` holds the complete ar/fr/en listing text,
  keyword set, and forbidden-claim list. Use it verbatim; confirm field limits
  in the Play Console form before submitting (limits may have changed).
- `privacy-policy.html` was rewritten to match the shipped code: PBKDF2 PIN,
  encrypted storage, Accessibility reads foreground app name only, UsageStats
  aggregate daily duration, local VPN only, no Firebase/ads.
- **Published URL (use this in Play Console):**
  `https://toufikben.github.io/KidGuard-core-dz-ultimate-/privacy/`
  Served by GitHub Pages from `docs/privacy/index.html`, HTTPS enforced. Re-publish
  by editing `privacy-policy.html` and copying it to that path.
- `metadata.json` no longer claims microphone or Gemini API capabilities that
  are not in the build. Data safety answers must match it.
- Screenshots in `store-assets/` are now **real captures of the running app**,
  produced by the `Store Screenshots` workflow on an emulator
  (`tools/store_shots.py` + `.github/workflows/store-screenshots.yml`): Protection
  Center, two blocked apps, a bedtime schedule, web filtering, and the parent
  gate. The earlier invented mock-ups ("Pair a device", "Location sharing", a
  photo of a child) have been deleted — they showed surfaces that do not exist in
  the build. See `store-assets/README-CAPTURE.md` for the file list and how to
  regenerate.

## 10. Launch readiness gaps (not fixable by code alone)
- Upload the Accessibility demo video and App content declarations in Play
  Console, and create the three subscription products (`pro_monthly`,
  `pro_yearly` as subscriptions; `pro_lifetime` as a one-time product — these
  exact IDs are hard-coded in `KidGuardBillingPlugin.java`).
- Store screenshots are captured from the 2.3 build by the `Store Screenshots`
  workflow (five real, Play-valid 24-bit PNGs). The Accessibility demo video is
  still outstanding.
- If the account is a personal developer account created after Nov 2023,
  budget the closed-test/tester requirement before production access.

## 8. January 27, 2027 change
Apps targeting API 37+ must declare why `ACCESS_FINE_LOCATION` is needed and use
the Android location button for one-time requests. KidGuard's requests are
continuous geofence monitoring, not one-time. Keep target SDK at 35/36 until the
declaration text above is submitted and approved.
