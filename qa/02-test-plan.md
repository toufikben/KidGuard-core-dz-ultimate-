# KidGuard v1.6 — Test Plan (pending device availability)

Build: GitHub Actions (latest `main`), signed release APK/AAB.
Primary device: RMX3910, serial IR7X5DJ7KZGEHMS8. Emulator: none (gap recorded).
Device QA is paused until the phone is explicitly declared free; do not start while another inspector is active.

## Priority rules
- P0 = install/boot, persistence, policy round-trip, VPN consent, Accessibility gate, no crash.
- P1 = full control sweep, rotation, offline, rate limit, notification actions.
- P2 = translation variants, theme, audio/siren, pairing flows (existing code, unchanged).

## Cases (case ID → ledger items)
| Case | Ledger | Priority | Steps | Expected |
|---|---|---|---|---|
| TC-01 | SC-01, C-07, C-24 | P0 | Install, launch, switch PARENT, open protection tab, save policy | S-08 visible; save shows "تم الحفظ"; no crash |
| TC-02 | SC-04, R-01 | P0 | Add app rule + block, force-stop, relaunch | rule persisted from encrypted store; gate reads same policy |
| TC-03 | SC-05, R-03, C-36 | P0 | Toggle web filter on → accept VPN consent | tunnel + notification; no crash |
| TC-04 | SC-06, C-51 | P0 | Stop VPN from notification; deny consent on re-enable | no crash; filter off |
| TC-05 | SC-07, C-50 | P0 | Read gate status card, tap open-settings | lands on Android accessibility settings; back returns |
| TC-06 | SC-08, R-02 | P1 | Enable accessibility, launch blocked app | BlockActivity shows correct reason; home action works |
| TC-07 | SC-09, R-04 | P1 | Set policy expiresAt in past via UI-renew inverse (test hook) | dialer allowed, other apps blocked |
| TC-08 | SC-10 | P1 | Rotate device on each protection tab | no crash, layout usable |
| TC-09 | SC-11, F-08 | P1 | Wrong PIN ×5 | lockout message, no crash |
| TC-10 | SC-12, R-01 | P1 | Airplane mode on, edit policy, airplane off | policy saved locally, no crash |
| TC-11 | C-26..C-49 | P1 | Exercise every control in Protection Center at least once | visible state change or expected dialog; logcat clean |
| TC-12 | S-02..S-07, C-12..C-23 | P2 | Sweep existing dashboard tabs and controls | no regressions; logcat clean |
| TC-13 | SC-02, S-12 | P2 | Switch to CHILD view and back | no crash |
| TC-14 | SC-14 | P0 | After every case: `adb logcat` filter KidGuard/AndroidRuntime | zero new fatal exceptions |
| TC-15 | S-17, C-52 | P0 | Open app picker on native, search, pick an app, save, verify rule appears with icon | picker populated, no crash |
| TC-16 | S-18, C-53, R-12 | P1 | Trigger bonus request from block screen, approve in Gate tab, verify bonus applies; repeat on a day with single-digit month/day | bonus visible and expires next day |
| TC-17 | S-19, C-54 | P1 | Read watch signals, clear log, check health badges, toggle Device Admin if available | real states shown, no crash |
| TC-18 | S-20, C-55 | P1 | Share last location, open maps, expand safety, export incident timeline (with active incident) | download succeeds, all actions visible |
| TC-19 | C-56, R-14 | P1 | Start incident manually, request check-in, wait >2 min without response, verify EXPIRED, resolve incident | states update correctly |
| TC-20 | ar/fr/en | P2 | Switch language, revisit ResponseCenter and Gate tab | no Arabic-only leftovers |
| TC-21 | SC-15, C-64 | P0 | Tap «مركز الحماية» → verify tab bar still visible → tap in-app back and hardware back | both return to map tab; tab bar never disappears |
| TC-22 | S-22, C-60 | P1 | Open Pro screen from settings; read status + countdown | TRIAL shown, 21-day countdown, no paywall on core features |
| TC-23 | C-58, C-59, SC-17 | P1 | Tap each plan (may be BLOCKED without Console products), tap restore | no crash; failure state visible; restore never grants Pro without Play entitlement |
| TC-24 | C-61, C-62, R-15 | P1 | Add 3 safe zones, tap add #4; add custom SafeSearch domain | upsell shown; core features remain usable; no data deleted |
| TC-25 | C-63, F-20 | P0 | Start incident, export timeline, confirm share sheet opens; cancel once | success text only after actual share; no false success on cancel |
| TC-26 | SC-16 | P1 | Set device clock +22 days (or use test hook), relaunch | EXPIRED shown, data kept, gated extras read-only; no core feature lost |
| TC-27 | S-23, C-65 | P0 | Fresh install / clear app data → launch | 3 intro pages in ar, "فهمت" persists; not shown again after relaunch |
| TC-28 | S-24, C-66..C-68 | P0 | Open Settings → Play card | QR visible & scannable to `com.kidguard.app`, copy button shows confirmation, replay intro reopens pages |
| TC-29 | C-69, C-70 | P1 | Health tab + map tab | no "offline queue" badge, protectionActive reflects real gate, child pin cannot be dragged to fake location |
| TC-30 | L-1..L-5 | P0 | Search UI for pairing tab / remote tracking claims | none present; privacy copy says fully local |
| TC-31 | S-25, C-71 | P0 | Protection Center → manage apps | all launcher apps with icons; tap/drag moves both ways; state persists after reload |
| TC-32 | S-25, C-72, C-73 | P1 | Add preset + enable auto-block-new; scan | matching app appears in blocked list with "تلقائي"; removing preset keeps manual choice |
| TC-33 | S-25, C-74 | P1 | Install a harmless test app / resume app | new app appears within 15s or on visibility change without manual refresh |
| TC-34 | S-26, C-75 | P2 | Header banner + health card | wording says local location service / local only; no ONLINE, no fake GPS accuracy |
| TC-35 | PIN gate | P0 | Force-stop app, reopen, open Settings | saved PIN still required on first open after restart |
| TC-36 | Settings | P0 | Open Settings from closed state | no React hook-order crash |
| TC-37 | Policy edit | P0 | Change app rule in Protection Center, relaunch | edit persisted without pressing Save |
| TC-38 | Battery | P1 | Health card on native | real battery level or "—", never fabricated 85% |
| TC-39 | Theme | P1 | Switch light/dark/system, relaunch | theme persists and dark: styles follow it |
| TC-40 | Email | P0 | Open mail alert settings | no SMTP password field; only mail composer hand-off |

## Entry criteria
- APK installs clean; app launches; primary device free of other inspector sessions.

## Exit criteria
- All P0 executed, 0 critical/high open, every executed case has screenshot + UI dump + logcat excerpt.
- Any failure classified APP BUG / TEST ISSUE / ENVIRONMENT / BLOCKED.

## Environment gaps
- No emulator: device matrix limited to one physical device.
- No Play Console access in this run: store declaration upload remains NOT VERIFIED (privacy policy needs a public HTTPS URL).
- AccessibilityService must be enabled manually in system settings (Android restriction, not an app bug).
- Microphone recording removed: no `RECORD_AUDIO` in manifest and no UI affordance. Do not reintroduce — prohibited feature.

## v2.6 emulator run (Dec 2026) — additions

Entry criteria: clean API 34 emulator, debug APK from Actions (CDP-driveable), `tools/qa_drive.py` executes TC-41..TC-76 sequentially in one session; per-case screenshots (CDP + native screencap for system screens) and `results.json` uploaded as artifact `qa-results` even on failure (`if: always()`).

Case groups (see ledger TC-41..TC-76 for the full list): onboarding+rationale (P0), shell/role (P0), dashboard quick actions (P1), protection header (P1), app manager core/block/mode/snapshot/presets/limits (P0/P1), web/VPN disclosure + DNS effect (P0), accessibility gate + block screen + limit/bonus lifecycle (P0), schedules UI + clock-driven engine (P0/P1), gate/health/watch + device admin (P1), map/zones/geofence (P0/P1), alerts/incident/ResponseCenter (P1), child view (P0), settings fields/store/privacy/export honesty (P0/P1), PIN lifecycle incl. lockout timing (P0), language/theme (P1), ProScreen via clock-shifted trial expiry (P1; real purchase BLOCKED on sideload — needs internal-track build), rotation/offline/persistence (P1), usage-access card (P1), delete-all-data (P0), logcat audit (P0).

Exit criteria unchanged: all P0 executed; 0 critical/high open; every executed case has artifact paths in `results.json`.
