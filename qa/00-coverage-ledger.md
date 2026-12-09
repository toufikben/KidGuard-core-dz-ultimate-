# KidGuard v1.5 — Coverage Ledger

Build: GitHub Actions run 46152237729, commit 81f8104, signed release APK.
Device: RMX3910 (realme, serial IR7X5DJ7KZGEHMS8), Android — see `adb shell getprop ro.build.version.release`.

## Screens (S)
- S-01 Splash / role gate (App.tsx role state, persisted)
- S-02 Parent Dashboard — map tab (`ParentDashboard.tsx`)
- S-03 Parent Dashboard — zones tab
- S-04 Parent Dashboard — alerts tab
- S-05 Parent Dashboard — health tab
- S-06 Parent Dashboard — pairing tab
- S-07 Parent Dashboard — settings tab / SettingsModal
- S-08 **Protection Center** (`ProtectionCenter.tsx`) — apps tab
- S-09 Protection Center — web tab
- S-10 Protection Center — schedules tab
- S-11 Protection Center — gate tab
- S-12 Child view / SOS (`ChildView.tsx`)
- S-13 Location rationale modal
- S-14 Block screen (`BlockActivity.java`)
- S-15 Android VPN consent dialog (system)
- S-16 Android accessibility settings (system)
- S-17 Protection Center — app picker sheet (native app list with icons)
- S-18 Extra-time request card / approval actions (Gate tab)
- S-19 Watch signals + service-health + optional Device Admin cards (Gate tab)
- S-20 ResponseCenter — share / emergency numbers / maps / safety / timeline export
- S-21 PIN gate modal (in-app dialog, not `window.prompt`)
- S-22 Pro screen — trial countdown, 3 plans, restore
- S-23 Onboarding — 3 intro pages (what/does-not/consent)
- S-24 Settings — Play Store link card (copy + QR + open)
- S-25 App block manager — primary Apps tab (not a modal): two wide lists with icons, drag/tap, presets, auto-block-new, stats chips; advanced limits/schedules moved into a collapsed section
- S-26 Local location banner ("خدمة الموقع المحلية")

## Controls (C) — enumerated from source
### Global / Nav
- C-01 Role switch PARENT ↔ CHILD (Navbar)
- C-02 Language selector AR/FR/EN (Navbar)
- C-03 Theme selector light/dark/system (Navbar)
- C-04 Settings icon → PIN gate → SettingsModal
- C-05 Online/offline indicator (read-only)
- C-06 Back / hardware back (Android)

### Parent Dashboard
- C-07..C-11 Tab buttons: map / zones / alerts / health / pairing / **protection**
- C-12 Add safe zone (SafeZoneForm)
- C-13 Delete safe zone
- C-14 Alert policy toggles (AlertPolicySettings)
- C-15 Sync now
- C-16 Siren toggle
- C-17 Audio recording start/stop
- C-18 Ping location / re-evaluate
- C-19 Generate pairing code
- C-20 Pair with code
- C-21 Revoke device
- C-22 Simulate-outside toggle (test affordance)
- C-23 Health diagnostics modal

### Protection Center (new)
- C-24 Save policy button
- C-25 Renew 30 days button
- C-26 Mode toggle BLOCKLIST ↔ ALLOWLIST
- C-27 App search input
- C-28 Add app input + add button
- C-29 Per-app block/allow toggle
- C-30 Per-app daily limit numeric input
- C-31 Per-app category select
- C-32 Add time window button
- C-33 Time window from/to selects
- C-34 Time window day chips (7)
- C-35 Delete window button
- C-36 Web filter master toggle → triggers VPN bridge
- C-37 Filter category toggles (7)
- C-38 SafeSearch toggle
- C-39 Block DoH toggle
- C-40 Block QUIC toggle
- C-41 Add custom blocked domain (input + enter/button)
- C-42 Delete blocked domain
- C-43 Delete allowed domain
- C-44 Add schedule button (`window.confirm`)
- C-45 Schedule name input
- C-46 Schedule behavior select (4 values)
- C-47 Schedule enabled toggle
- C-48 Delete schedule
- C-49 Verify PIN button
- C-50 Open accessibility settings button (conditional: gate disabled)
- C-51 VPN stop action in notification
- C-52 Open app picker / search / pick installed app (S-17)
- C-53 Approve / deny extra-time request (S-18)
- C-54 Refresh watch signals / clear event log / lock-now / enable Device Admin (S-19)
- C-55 Share last location / call emergency / open maps / toggle safety / export timeline (S-20)
- C-56 Start incident manually / close incident / request check-in (S-21 area)
- C-57 Acknowledge expired check-in state in dashboard
- C-58 Three Pro plan buttons (monthly / yearly / lifetime)
- C-59 Restore purchases button
- C-60 Trial countdown badge
- C-61 Gated safe-zone #4 (upsell, no add form)
- C-62 Gated custom SafeSearch domain (upsell)
- C-63 Gated incident timeline export (native share)
- C-64 In-app back from Protection Center → parent map tab
- C-65 Onboarding 3 pages → "فهمت" persists
- C-66 Replay intro from Settings
- C-67 Copy Play Store link (clipboard + fallback)
- C-68 QR shows and encodes `com.kidguard.app` URL
- C-69 Health card shows real native gate state, no fake sync badge
- C-70 Child marker not draggable
- C-71 Drag/tap app allowed → blocked → allowed with icon retained
- C-72 Preset package auto-blocked when app appears; preset removable
- C-73 Auto-block-new toggle applies to newly scanned apps
- C-74 App list refreshes on return to app / 15s poll
- C-75 Local location banner wording, no "remote tracking" claim

## Features (F)
- F-01 Role/persistence (localStorage role key)
- F-02 Geofence + risk engine + alerts
- F-03 Location tracking (Geolocation + background service + notification)
- F-04 Safe zones CRUD
- F-05 Pairing / device revocation
- F-06 Health diagnostics / offline queue
- F-07 Siren + audio recording
- F-08 **PBKDF2 PIN + rate limit + legacy migration**
- F-09 **Encrypted policy store (Android Keystore) + web fallback**
- F-10 **Deterministic DecisionEngine (policy expiry, allowlist, schedules, windows, limits)**
- F-11 **AppGate AccessibilityService + BlockActivity**
- F-12 **Local VPN DNS sinkhole + DoH/QUIC blocking**
- F-13 **Transparency disclosures in-app and store listing**
- F-14 **FGS restart on boot/update + notification**
- F-15 **Incident Mode + check-in + last trusted location with age/accuracy (local-only)**
- F-16 **ResponseCenter: manual share, emergency numbers, maps link, safety guidance, timeline export**
- F-17 **Local watch signals + optional Device Admin force-lock + service-health snapshot**
- F-18 **Removed dead microphone recording UI (no RECORD_AUDIO permission; prohibited feature)**
- F-19 **Pro entitlement (21-day trial, Play Billing, gated extras only)**
- F-20 **Native share bridge for incident timeline (replaces false WebView blob download)**

## Relationships (R) — shared state
- R-01 C-24 Save policy → F-10 DecisionEngine → F-11 AppGateService (native reads `kidguard.policy.v1`)
- R-02 C-26 mode / C-29 block toggle → F-10 → Block screen S-14
- R-03 C-36 web toggle → F-12 VPN start/stop → Android consent S-15 → notification C-51
- R-04 C-25 renew expiry → F-10 expiry branch (`POLICY_EXPIRED`)
- R-05 C-04 PIN gate → F-08 → SettingsModal + Protection Center gate tab
- R-06 C-01 role switch → F-01 → visible screens S-08..S-12
- R-07 C-12/13 safe zones → F-02 risk → S-04 alerts
- R-08 C-15 sync → F-06 offline queue → C-04 health
- R-09 C-46 schedule behavior BLOCK_INTERNET_ONLY → F-12 VPN (currently NOT wired — gap)
- R-10 C-49 legacy PIN verify → F-08 migration → persisted PBKDF2 hash
- R-11 C-52 picker → addApp → C-24 Save → F-11 gate reads new package
- R-12 C-53 approve → native bridge writes bonus → both web & native day keys padded (regression: single-digit month/day)
- R-13 C-56 manual incident → F-15 Incident Mode → S-20 export timeline
- R-14 check-in TTL → EXPIRED surfaced in dashboard without child response
- R-15 entitlement (`isPro`) → gated extras (safe-zone #4, custom domains, export) — core features unaffected
- SC-15 Protection Center → tab bar stays visible → in-app back + hardware back both return to map
- SC-16 trial 21d → EXPIRED non-destructive, gated extras read-only, data kept
- SC-17 purchase → restore → GRACE → expiry; lifetime never expires

## Scenarios (SC)
- SC-01 Cold start → PARENT → map → protection center
- SC-02 Cold start → CHILD view
- SC-03 App backgrounded → foreground → state preserved
- SC-04 Process death (`am force-stop`) → relaunch → policy persisted
- SC-05 VPN consent granted → tunnel starts → notification visible → stop
- SC-06 VPN consent denied → filtering off → no crash
- SC-07 Accessibility disabled → gate card red → open settings button
- SC-08 Accessibility enabled → launch blocked app → block screen
- SC-09 Policy expired → all non-core apps blocked; dialer works
- SC-10 Rotation (portrait ↔ landscape) on Protection Center
- SC-11 Wrong PIN 5× → rate-limit lockout
- SC-12 Offline → policy edits still saved locally
- SC-13 Boot / MY_PACKAGE_REPLACED → service restarts with notification
- SC-14 Logcat clean after every significant action (no crash/ANR)

## First pass — executed 28 Nov 2026 (build 81f8104 / Actions 46152237729)
| Case | Status | Evidence | Notes |
|---|---|---|---|
| TC-01 | PASS | `qa/artifacts/pc-apps-tab.png`, `pc-apps-tab.xml`, `tc01-saved.png`, `tc01-saved.txt` | Installed signed v1.5 (code 6), granted notifications + precise location, opened PARENT → Protection Center → apps tab. |
| TC-02 | PASS | UI dump after `am force-stop` + relaunch showed `com.facebook.lite` still present with `محجوب: lite` | Policy persisted in encrypted store across process death. |
| TC-03 / TC-04 | NOT VERIFIED | — | VPN consent flow not exercised in first pass. |
| TC-05 | PARTIAL | `tc05-gate-tab.png`, `tc05-gate-tab.txt` | PIN gate card visible; accessibility status card exists below fold, not reached before device handoff. |
| TC-06..TC-14 | NOT VERIFIED | — | — |
| Global | FAIL → FIXED | repeated taps after back key opened `com.nabd.journal` / `com.facebook.lite` | Hardware back closed app; replaced with in-app back handling in `App.tsx`. Needs re-test. |
| Native policy read | FAIL → FIXED | code review | VPN read plain prefs while `PolicyStore` writes encrypted prefs. Fixed; needs re-test. |
| PIN entry | FAIL → FIXED | role switch produced no visible dialog | `window.prompt` replaced by in-app modal; needs re-test. |

Device was released to launcher at user request before completing pass; full sweep resumes when device is available again.

Status legend: NOT RUN / PASS(path) / FAIL(path) / BLOCKED(reason).

## v2.6 emulator run (Dec 2026) — TC-41..TC-76

Environment: GitHub Actions emulator (API 34, pixel_5, google_apis x86_64), debug build from `main` (FLAG_DEBUGGABLE -> CDP drive). Driver: `tools/qa_drive.py`. Evidence: artifact `qa-results` (per-case PNGs + `results.json` + full `logcat.txt`).

New/changed coverage vs v1.6 ledger:
- Onboarding C-65 extended: back button, persistence (TC-41); location rationale modal flow incl. deny->geoError (TC-42; new control row from App.tsx rationale).
- DEV simulation banner must be ABSENT in production build (TC-43 regression guard).
- AppBlockManager as primary UI (S-25): search/refresh/pagination (TC-46), mode columns (TC-48), blockNewApps snapshot semantics (TC-49), presets (TC-50), advanced limits incl. windows/day-chips/category (TC-51).
- VPN prominent-disclosure cancel/agree + native tunnel evidence + DNS sinkhole effect (TC-52..TC-54; R-03 extended).
- Accessibility disclosure cancel/agree + card flip after enable (TC-55; SC-07).
- Native BlockActivity + LIMIT_REACHED extra-time request button (only for limit blocks) (TC-56, TC-57); bonus approve/deny + bonusMinutesToday (TC-58; R-12).
- Schedule engine with device clock inside BLOCK_ALL window (TC-60; R-09 note: BLOCK_INTERNET_ONLY wiring retested only at UI level in TC-59).
- Device Admin activate/lockNow/wake/deactivate lifecycle (TC-62).
- MapView controls: zoom/recenter/fit-all/legend/auto-follow/tap->form (TC-63).
- Safe zones: form presets/slider/use-current/direct radius, QR/copy/store links in Settings (TC-64, TC-69).
- Geofence exit/entry alerts foreground + backgrounded (TC-65; closes Nov NOT-VERIFIED gap).
- Incident/check-in lifecycle + ResponseCenter share fallback/export via native share chooser (TC-66, TC-67; F-1 retest: Settings export file existence in TC-69).
- ChildView SOS countdown cancel/fire + manual-SMS no-phone guard (TC-67).
- Settings clamps (confirmations/delay/battery), conditional email/battery sections (TC-68).
- PIN lifecycle: set/mismatch alert, 60s grace, 5-fail 30s lockout persisted, scope separation settings vs role-switch, gate-tab verify (TC-70; F-08, R-05, R-10).
- Language/theme only via Settings (Navbar props dead — verified absence), dir flip + persistence (TC-71).
- ProScreen reached via trial expiry (clock +22d): plans/restore/back, anti-rollback clock behavior recorded (TC-72; SC-16/17 partial — real purchase NOT VERIFIED on sideload).
- Rotation, offline edits, force-stop persistence (TC-73; SC-03/04/10/12).
- UsageStats card flow: denied -> settings deep-link -> granted hides card (TC-74).
- Delete-all-data wipe -> fresh onboarding (TC-75).
- Logcat audit zero FATAL/ANR (TC-76; SC-14). Run BEFORE delete-all (TC-75) so the wipe reload does not mask session errors.

Status per case: see `results.json` in the run artifact; summary in `qa/05-qa-report.md` (v2.6 section).
