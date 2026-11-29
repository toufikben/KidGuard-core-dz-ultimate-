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
