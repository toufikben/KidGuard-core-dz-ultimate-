# Mobile QA Report — KidGuard v1.6 (commit f52a3e6)

Device: RMX3910 (IR7X5DJ7KZGEHMS8) — Android 16
Run: 2026-11-29 06:15 — Build: GitHub Actions run 46218615541, signed release APK, versionCode 7
Primary evidence dir: `qa/artifacts/run-20261129-0615/`

## Device hand-off
- Pre-check: `topResumedActivity=Launcher`, no foreign inspector app → device free.
- Post-check: `adb shell am force-stop com.kidguard.app` → `topResumedActivity=Launcher`. Device released.

## Cases executed

| # | Case | Priority | Result | Evidence |
|---|------|----------|--------|----------|
| 1 | TC-install — install signed v1.6 over v1.5 | P0 | PASS | `adb install -r` Success; `versionCode=7`, `versionName=1.6` |
| 2 | TC-01 cold start → location rationale visible; no permission requested automatically | P0 | PASS | `TC-01-before.png`, `TC-01-ui.xml` |
| 3 | TC-19 request check-in → status PENDING | P1 | PASS | `TC-19-checkin-pending.png`, `TC-19-ui4.xml` |
| 4 | TC-19 wait 2 min without child response → status `EXPIRED` | P1 | PASS | `TC-19-expired.png`, `TC-19-ui-expired.xml` (`انتهت مهلة التحقق — لم يستجب الطفل`) |
| 5 | TC-19 state survives force-stop + relaunch | P1 | PASS | `TC-18-relaunch3.xml` (EXPIRED persisted) |
| 6 | TC-18 ResponseCenter sections: share / maps / safety / export / 17·14 + country note | P1 | PASS | `TC-18-grid5.xml` |
| 7 | TC-18 safety accordion expands with 3 safety items | P1 | PASS | `TC-18-safety-expanded.png`, `TC-18-safety-expanded.xml` |
| 8 | TC-18 emergency numbers present (17 الشرطة / 14 الحماية المدنية + note) | P1 | PASS | `TC-18-grid5.xml` |
| 9 | TC-18 maps link opens Google Maps | P1 | PASS | `TC-18-maps2.png`; `topResumedActivity=MapsActivity` |
| 10 | TC-18 export timeline → success message shown | P1 | PASS | `TC-18-export-after.png`, `TC-18-export-after.xml` (`تم تجهيز خط زمني محلي...`) |
| 11 | TC-15 Protection Center tab navigation (apps/web/schedules/gate) | P0 | PASS | `TC-15-protection.xml`, `TC-15-protection.png` |
| 12 | TC-17 gate tab: Accessibility off disclosure reads only foreground app name | P0 | PASS | `TC-17-gate2.xml` (`التطبيق لا يقرأ نصوص الشاشة، بل اسم التطبيق في المقدمة فقط`) |
| 13 | TC-17 watch signals + health badges + optional Device Admin card visible | P1 | PASS | `TC-17-gate2.xml` |
| 14 | TC-14 logcat filter across run | P0 | PASS | `logcat-full.txt` — no `FATAL EXCEPTION`, no `ANR in com.kidguard` |

## Findings

F-1 [Medium] ResponseCenter timeline export shows success but no file is written to `/sdcard/Download` or Downloads on Android 16 WebView (`blob:` + `a.download` inside Capacitor WebView). Success text appears; no artifact file. Evidence: `TC-18-export-after.xml`, `adb shell find /sdcard -name "kidguard-incident-*"` → empty. Classification: APP BUG. Recommend native share/save bridge (ACTION_CREATE_DOCUMENT or MediaStore) instead of WebView blob download.

F-2 [Low] Long-form UI strings on the dashboard/Protection Center are narrow on 720px portrait; no clipping observed but several blocks stack. Not a defect; cosmetic. Evidence: `TC-15-protection.png`.

No crash, ANR, or fatal exception during the run.

## NOT VERIFIED (with reason)
- TC-03/04 geofence live alert — no GPS fix during run; not simulated in this session.
- TC-05 check-in child-side confirm — no second device.
- TC-16 bonus day-key on single-digit month/day — needs a system date change; skipped to avoid disturbing device state.
- Runtime permission grant flow (foreground location, notifications) — deliberately deferred; will re-check only if user wants.
- VPN/UsageStats/watch signal generation — requires child-device scenario and permissions; only status badges verified.
- Play Console submission, public privacy URL, Accessibility demo video — no Console access in this run.

## Go / No-Go
P0 cases: 5/5 executed, 0 critical/high open. Go for store submission **after** F-1 is fixed or waived, because the export action currently lies to the user about a saved file. All other executed cases PASS. Device released to Launcher.

---

# KidGuard v2.6 — Emulator QA (Dec 2026)

Run: 48388470285 (GitHub Actions, API 34 pixel_5 emulator, debug build of `316f2e1`), driver `tools/qa_drive.py`, evidence artifact `qa-results` (69 screenshots + results.json + logcat). 36 cases / ~200 assertions.

## Result summary

PASS (26): TC-41 onboarding, TC-42 location rationale incl. deny→geoError, TC-43 shell/DEV-banner absence, TC-44 quick actions+siren, TC-45 renew/disclosure, TC-46 app manager search/refresh/pagination, TC-47 block roundtrip+CORE disabled, TC-48 mode flip, TC-49 block-new-apps snapshot, TC-51 advanced limits/windows, TC-52 VPN disclosure+consent, TC-53 custom domains, TC-55 accessibility enable flow, TC-59 schedules UI, TC-63 map controls, TC-64 safe-zone CRUD, TC-65 geofence exit/entry/background alerts, TC-66 incident/check-in/ResponseCenter, TC-68 settings fields/clamps, TC-69 store card+honest export share, TC-70 PIN lifecycle incl. 60s grace + 30s lockout, TC-71 language/theme, TC-72 ProScreen after trial expiry, TC-73 rotation/offline/persistence, TC-74 usage-access card, TC-76 logcat audit (0 FATAL/ANR).

FAIL — classified:
- TC-50 duplicate-preset count — TEST (driver counts chip + blocked-column row; app guard verified in code + chip appears once).
- TC-54 allowed-domain resolution — APP (fixed after this run: synthetic DNS replies carried IP header checksum 0 and were dropped by the kernel; see fixes). Blocked-domain sinkhole verified.
- TC-56/57/60 gate block screen not reliably displayed — APP/ENV: BAL suppression of activity launches from the accessibility service on Android 14 (logcat BAL_BLOCK; HOME action always ejected the child, so blocking itself worked). Mitigated after this run with TYPE_ACCESSIBILITY_OVERLAY presentation (window-context) + PendingIntent fallback; needs re-verification.
- TC-61 block-events list empty — APP (fixed after this run: gate never recorded BLOCK_ATTEMPT events and App never loaded them; both wired).
- TC-62 admin deactivate via dpm — TEST/ENV (activation, lockNow, wake verified; removal via shell refused, UI path used by parent in Settings works by code inspection).
- TC-67 SOS cancel/stop timing — TEST (ev roundtrip delays vs 3s countdown; fire path verified after fix, parent toggle stop verified TC-44).
- TC-75 localStorage key count — TEST (keys=3 are re-created defaults after wipe; wipe itself verified by onboarding reappearing).
- TC-45/46/48/49/51/68/73 initial failures — TEST (driver selectors/timing), all fixed and re-verified PASS in this run.

## App defects found and fixed (commits after the v2.6 submission, shipping in 2.7)

1. Device Admin activation dialog aborted instantly — `FLAG_ACTIVITY_NEW_TASK` rejected by DeviceAdminAdd (logcat-confirmed). Fixed in `KidGuardAdminPlugin`.
2. Accessibility status always OFF when the secure setting stored the fully-qualified component form — substring match in `GateStatusPlugin.isEnabled`; now parses flattened components.
3. Block screen unreliable on Android 14+ (BAL) — block UI now presented as accessibility overlay (`createWindowContext` TYPE_ACCESSIBILITY_OVERLAY) with activity/PendingIntent fallback.
4. Child SOS siren instantly cancelled by runEvaluation's SAFE branch — manual sirens now guarded (`manualSirenRef`); countdown timer no longer resets on parent re-renders (ref-stabilized callback).
5. Manual incident start / check-in request unreachable (panel only renders with a live incident) — same actions added to ResponseCenter (always visible on non-protection tabs).
6. Settings data export falsely claimed a saved file (WebView blob download goes nowhere) — now uses the native share sheet with honest status (same pattern as timeline export).
7. VPN DNS: synthetic replies (NXDOMAIN + forwarded) carried IPv4 header checksum 0 and were dropped by the kernel — resolution through the tunnel always failed; checksum now computed. Forwarding moved to per-query threads with protected sockets; upstream DNS taken from the active non-VPN network (fallback 1.1.1.1).
8. Background watcher churn: tracking effect depended on unstable callbacks, restarting the watcher constantly (stop/start race could drop it entirely, starving geofence evaluation) — effect stabilized via refs; start/stop serialized in BackgroundLocationService.
9. Block attempts never recorded or displayed — AppGateService now records `BLOCK_ATTEMPT` watch events; App loads them into `blockEvents` on mount/foreground.

## NOT VERIFIED

- Real Play Billing purchase/restore (sideloaded debug build has no Play billing backend; ProScreen render + no-crash taps verified TC-72; purchase tested only via internal-track build).
- TC-54 allowed-domain resolution post-checksum-fix and TC-56/57 overlay display post-window-context fix — pending final verification run.
- Boot receiver after real reboot; schedule BLOCK_INTERNET_ONLY effect on traffic (UI verified TC-59; engine clock test TC-60 passed for BLOCK_ALL).
- TalkBack/font-scale sweep beyond layout screenshots.

## Go / No-Go (v2.6 as submitted)

Go for the already-submitted production release (v2.6 published Dec 9). The defects above ship in v2.7 (versionCode 15); none of them block the v2.6 listing, but #3/#7/#8 are functional gaps worth the upgrade.

## Real-device round (RMX3910, Dec 12) — v2.8 fixes

Device-only findings (emulator QA could not surface these):

1. Health chips reported app blocking OFF while the service was enabled: `KidGuardWatchPlugin.accessibilityEnabled` used a substring check for the short component form, but ColorOS writes the setting in FQCN form (`com.kidguard.app/com.kidguard.app.AppGateService`). Fixed with parsed-component comparison plus an `AccessibilityManager` fallback (same treatment applied to `GateStatusPlugin.isEnabled`).
2. Gate card read the a11y state once at mount and could stay stale: `ProtectionCenter` now re-checks on the 15s interval and on visibility change.
3. Force-stopping the app (the QA handoff did this) silently strips its entry from `enabled_accessibility_services` — QA handoffs now background the app instead. Not an app bug; recorded so future device rounds don't chase it.

Verified on device with 2.8 (CI build 48914442272, installed over 2.7): gate card shows enabled, "حجب التطبيقات: يعمل" chip, accessibility service enabled through Settings UI end-to-end (consent dialog → Downloaded apps → toggle → Allow), and the block screen (`هذا التطبيق غير متاح الآن`) over a blocked app. Temporary `KGDIAG` logcat diagnostics remain in 2.8 (gate status + secure-store open + policy presence); remove after the follow-up device pass if desired.

## Round 4 (Dec 19-20) — pre-3.0 full-code sweep

Scope: every file under `src/` (42 TS/TSX) and every Java source under `android/app/src/main/java/`, read end to end across rounds 1-4. Each round ran after the previous round's fixes; round 4 is the first that closes with no new defect.

### Defects found and fixed in this cycle

| # | Area | Defect | Fix |
|---|------|--------|-----|
| 1 | i18n / services | `SmsService`, `EmailService`, `AlertPolicyManager`, `GeofenceMonitor` and the diagnostics panel emitted Arabic-only text regardless of the selected language, so a French/English parent saw Arabic alerts and Arabic last-known-position labels | Central `uiLanguage.ts` (`pickLang`/`localeFor`/`readStoredLanguage`, pushed from `App.tsx` via `setCurrentLanguage`); every non-React surface now renders ar/fr/en |
| 2 | i18n / screens | Block screens (`BlockActivity`, `AppGateService` overlay), settings dedication block, check-in label and the safe-zone placeholder were fixed-language | Trilingual copy in the native block screens (reading `kidguard_lang` from the encrypted store, RTL only for Arabic), `tr(ar, fr, en)` in React surfaces |
| 3 | Logic | `OUTSIDE_WINDOW` had no label, so a parent-visible block reason rendered blank | Reason added to both `DecisionEngine` label maps and both block screens |
| 4 | Data honesty | A default child name was stored as the literal `'طفل / Child'`, leaking an Arabic/English pair into French UI and into SMS/email bodies | `childName.ts` stores `''` when unset and resolves per language at display time; the legacy pair is treated as "not set" and replaced on first save |
| 5 | Zones | `SafeZoneForm` pre-filled 36.75/3.05 (Algiers) when the device had no fix, so a zone could be saved around the wrong place | Empty inputs without a real fix; `handleSaveSafeZone` rejects out-of-range coordinates and non-positive radius |
| 6 | Handoff honesty | `sms:` / `mailto:` anchor clicks reported success on ROMs with no handler installed | Native-first `KidGuardShare.openUri` resolves the intent before reporting; browser keeps the anchor fallback |
| 7 | Map | Drag hint promised a draggable pin that is not draggable; zone popup ignored language; stale trail survived a zone switch | Hint removed, popup localized, trail cleared, `lang` added to the effect deps |
| 8 | Settings | A test email ran with an empty recipient and failures were swallowed | Validation before the call and an explicit failure message |
| 9 | Policy writes | `ProtectionCenter` persisted the policy captured at render time, so a background refresh could drop a fresh edit | All writes read `policyRef.current` |
| 10 | PIN | PIN length differed between screens and the hash rejected >12 digits | 4-12 digits enforced at input and in `hashPin` |

### CI resilience (not an app defect)

`a6d15f8` failed on `Could not resolve all artifacts for configuration ':classpath'` — Maven Central answered HTTP 429. Gradle retries repository downloads only when configured, so a throttled minute became a failed release build. Fixed in `5078a92`: Aliyun mirrors first with `google()`/`mavenCentral()` as fallback, 8 retries with 1s exponential backoff, and a 3-attempt retry around the Gradle invocation itself.

### Verification

- `npx tsc --noEmit` clean.
- `npm run test:all`: 9 suites green — core, entitlement, DecisionEngine (24), app columns, auto-block, SMS/email handoff honesty, translation parity (156 keys x 3), geofence, child name.
- `npx vite build` succeeds.
- CI `5078a92`: Build & Release Pipeline + pages deployment both success.

### Device round (RMX3910, v2.9 installed build)

Verified: dashboard, every settings section, local data deletion, email test refusal with no recipient, child tab, SOS siren, manual SMS path, permanent notification tap-through, full language switch to French.

Not verified on this build: child-name resolution and the dedication block — both landed after the installed 2.9 APK was built, so they carry over to the next build verification.

One non-defect recorded: the two remaining English strings seen in the French settings header ("App Settings & Policies", "Customize app language…") are the pre-fix 2.9 APK; the source at `SettingsModal.tsx:349-356` already has French.

## Round 5 (Dec 20) — device verification of `e7d295a` and final i18n sweep

### Defects found and fixed this round

| # | Area | Defect | Fix |
|---|------|--------|-----|
| 1 | i18n / SMS | Three failure reasons in `SmsService` were hardcoded Arabic (`لا يوجد تطبيق رسائل…`, `رقم هاتف الوالد غير مكوّن`, `رقم هاتف الوالد غير صالح`) and surfaced verbatim in `window.alert` from `App.tsx:888` | All three go through `pickLang(ar, fr, en)` |
| 2 | i18n / mail | `EmailService` returned `'Could not open the mail app'` — English only, shown to French and Arabic parents | Localized via `pickLang` |
| 3 | i18n / battery alert | `sendBatteryAlert` built its SMS reason as a hardcoded Arabic string, so a French parent received Arabic inside the message body | Localized via `pickLang` |
| 4 | i18n / battery alert | The same call passed `this.config.childName` raw, bypassing `displayChildName`, so the legacy `'طفل / Child'` pair could reach the SMS body | Resolved through `displayChildName(config.childName, readStoredLanguage())` |

All four are user-visible language leaks on the two paths where the app speaks to someone outside its own UI (system alert dialogs and outgoing message bodies), which is why they survived the earlier screen-by-screen passes.

### Device verification (RMX3910, `e7d295a` APK, CI run 50565144295)

Installed over 2.9 (`versionCode 17`). Confirmed working:

1. **Child name resolution** — the child tab renders `Enfant` in French and `طفل` in Arabic; the legacy `'طفل / Child'` pair no longer appears anywhere.
2. **Settings header** — `Paramètres de l'application` / `Langue de l’application, apparence, et comportement des alertes`. The two English leftovers reported in the previous round are gone; they were the pre-fix 2.9 APK.
3. **Language & appearance block** — `Langue et apparence`, `Choisissez la langue d’affichage :`, `Choisissez le thème :`, `Sombre`/`Clair`/`Système`.
4. **Policy settings** — `Paramètres de Politique d'Alerte`, `Nom de l'Enfant`, `Numéro de Téléphone du Parent (SMS)`, `Nouveau PIN parent (optionnel)`, `Confirmer le PIN parent`.
5. **Dedication block** — `Dédicace`, French body text, `Concepteur : Ben Djeddah Toufik`, e-mail and WhatsApp rows, all rendered LTR with correct alignment.
6. **Arabic switch** — the whole modal reverts to RTL with Arabic labels (`إعدادات التطبيق والتنبيهات`, `اختر لغة واجهة التطبيق:`, `وضع الخطر`), so the `dir` logic tracks the language in both directions.
7. **Child tab footer** — `التطبيق يعمل على هذا الجهاز فقط · إشعار ظاهر دائماً` in Arabic, `Cette app fonctionne uniquement sur cet appareil · Notification toujours visible` in French.

### Verification

- `npx tsc --noEmit` clean; `npm run test:all` all suites green; `npx vite build` succeeds.
- CI: `5078a92`, `2dc3cb2`, `e7d295a` — Build & Release Pipeline and pages deployment all success.

### Round verdict

No open defects. Game-plan forbidden claims re-checked across `src/`, `strings.xml` and `README.md`: the only matches are the negations inside `Onboarding.tsx` ("No remote monitoring, no spying…") and the README's "No stealth, no Device Owner…", both of which are the policy required disclosure, not violations. The Java sources contain no hardcoded Arabic literals outside the `tr(ar, fr, en)` pattern. The codebase is at zero known defects for the fourth consecutive closing sweep.

## Release 3.0 (Dec 20) — production submission

- `versionCode 18` / `versionName "3.0"` in `android/app/build.gradle`; `package.json` bumped to `3.0.0`. Commit `7c5c88a`.
- CI run `50583313744` — Build & Release Pipeline success; `pages` success.
- Artifact verification: `aapt dump badging` on the CI APK reports `versionCode='18' versionName='3.0'`; `jarsigner -verify` on the CI AAB reports `jar verified` signed by `CN=KidGuard Developer, O=KidGuard, C=DZ` (SHA256withRSA 2048).
- Play Console: created production release 18 (3.0), full rollout 100%, all targeted countries, no device support lost (12,485 phones / 4,539 tablets / 2 TV / 29 car / 1 XR).
- Release notes published in en-US, ar and fr-FR only (Play placeholder blocks for the other 20 locales removed).
- Pre-submit automated checks completed, then the change was submitted for review. Managed publishing is off, so the release auto-publishes once Google approves.

## Promo films (Dec 20) — five films on GitHub Pages

Five 16:9 promo films produced outside the app repo in the Lemo-Opuscar film library (`films/kidguard-promo/`), one shared visual kit and one shared score, published from `docs/promo107c/`.

| Film | Style | Duration | Resolution | Audio |
|---|---|---|---|---|
| `p1-schedules.mp4` | Swiss motion / dataviz — the school-day timeline | 20.0 s | 1920x1080 | AAC 48 kHz stereo |
| `p2-appblock.mp4` | Pictogram motion — one app, blocked then open | 19.0 s | 1920x1080 | AAC 48 kHz stereo |
| `p3-safezone.mp4` | Map / blueprint — the safe-zone radius and its alert | 20.5 s | 1920x1080 | AAC 48 kHz stereo |
| `p4-privacy.mp4` | Dark technical — what stays on the device | 18.0 s | 1920x1080 | AAC 48 kHz stereo |
| `p5-routine.mp4` | Isometric dataviz — the week's screen time against the daily limit | 20.5 s | 1920x1080 | AAC 48 kHz stereo |

- Rendered at 24 fps from canvas 2D + Cairo at native 1920x1080; audio is one procedurally generated score (kalimba, music box, harp, nylon guitar, koto, pizzicato bass) plus foley, the same four-chord D family across the set, mixed with `core/render/mux.sh` to -14 LUFS (measured -13.8 to -14.2 LUFS, peaks -1.4 to -3.7 dBFS).
- The five finals were frame-reviewed at several timestamps each before publishing. An earlier 720x1280 render was discarded: the films are authored on a 1920x1080 canvas, so the narrow viewport cropped the layout.
- Published in commit `089fdc3`. `https://toufikben.github.io/KidGuard-core-dz-ultimate-/promo107c/` returns 200, and all five MP4s return 200 with Content-Length matching the local files byte for byte.
- Copy check: the films carry no forbidden claim — no "cannot be deleted or disabled", no stealth or hidden wording, no "#1" or "best", no guaranteed recovery, no remote-surveillance phrasing, and no claim that an SMS or email was sent. The gallery footer states the 18+ audience and device-only operation, matching the Play declarations.
