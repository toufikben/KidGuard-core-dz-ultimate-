# KidGuard v1.5 — Test Plan (executed on connected device)

Build: GitHub Actions 46152237729, commit 81f8104, signed release APK.
Primary device: RMX3910, serial IR7X5DJ7KZGEHMS8. Emulator: none (gap recorded).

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

## Entry criteria
- APK installs clean; app launches; primary device free of other inspector sessions.

## Exit criteria
- All P0 executed, 0 critical/high open, every executed case has screenshot + UI dump + logcat excerpt.
- Any failure classified APP BUG / TEST ISSUE / ENVIRONMENT / BLOCKED.

## Environment gaps
- No emulator: device matrix limited to one physical device.
- No Play Console access in this run: store declaration upload remains NOT VERIFIED.
- AccessibilityService must be enabled manually in system settings (Android restriction, not an app bug).
