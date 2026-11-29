# KidGuard v2.1 — Local-only cleanup + onboarding + store link/QR

**Goal:** Remove the fake remote parent→child layer, keep the local blocker engine, and add onboarding pages plus a copyable Play Store link and QR in Settings.

**Spec source:** `docs/logic-audit-2026-11-29.md` (L-1..L-10).

## Global constraints
- Builds via GitHub Actions only. Version `2.1` / `versionCode 9`.
- Audience parents/adults 18+, visible icon, persistent notification, no stealth.
- No server, no FCM, no network in the decision path.
- Do not reintroduce microphone, SMS auto-send, Device Owner/Kiosk.

## Tasks

### T1 — Remove pairing/network layer
- Delete `src/services/PairingService.ts`, `src/components/PairingModal.tsx`, `src/services/SyncApiService.ts`, `src/services/OfflineQueueService.ts`, `server/index.mjs`.
- Remove `DevicePairing` from `src/types/index.ts`.
- `App.tsx`: drop pairing state/handlers, `runEvaluation` no longer enqueues events; `handleSyncNow` becomes local state refresh only.
- `ParentDashboard.tsx`: remove `pairing` tab, button and content; remove props.
- `AlertPolicyManager.ts`: remove network enqueue on email failure; log locally only.
- `tests/core.test.ts`: remove offline-queue/sync section; keep protection-state tests.
- Update `translations/index.ts`: remove pairing/sync keys; add onboarding/store-link keys.
- Docs: mark remote sync as removed in `metadata.json`, `privacy-policy.html`, `PLAY-LISTING-COPY.md`.

### T2 — Honest health + map + siren
- `HealthMonitorService.ts`: `protectionActive` derived from actual native bridge (`KidGuardGate.isEnabled`, VPN status) when available; web fallback `false`. Wire `updateLastSyncTime` into local refresh. `setPermissionStatus` driven by actual permission checks where possible.
- `MapView.tsx`: `draggable: false` on child marker; remove `onChildLocationChange` prop and its `App.tsx` handler.
- Simulation affordance: hide in production unless `import.meta.env.DEV`; remove fake immediate siren bypass.

### T3 — Onboarding (brief intro pages)
- New `src/components/Onboarding.tsx`: 3 short pages (ar/fr/en):
  1. ما يفعله التطبيق: حجب تطبيقات/مواقع محلياً على هذا الجهاز.
  2. ما لا يفعله: لا مراقبة عن بُعد، لا تجسس، لا قراءة رسائل، لا تتبع حي.
  3. الموافقة والإفصاح: إشعار دائم + أيقونة ظاهرة + موافقة الوالد/الطفل.
- Dismiss with «فهمت» persisted via `SecureStore` key `kidguard.onboarding.v1`; shown before role gate on first launch; skippable from Settings ("إعادة عرض الشرح").

### T4 — Store link + QR in Settings
- Add `qrcode` dependency (npm) with bundled types.
- `SettingsModal.tsx`: new card «التطبيق على Google Play» with:
  - copyable link button (`navigator.clipboard.writeText`, fallback `document.execCommand('copy')`),
  - QR generated via `QRCode.toDataURL(PLAY_STORE_URL)` shown as `<img>` with aria-label,
  - open-in-browser button.
- `PLAY_STORE_URL` constant in `src/config.ts`: `https://play.google.com/store/apps/details?id=com.kidguard.app`.
- Copy + QR strings in ar/fr/en. All buttons ≥44px.

### T5 — Verification
- `npm run lint`, `npm test`, `npx tsx tests/entitlement.test.ts`, `npx tsx tests/decision-engine.test.ts`.
- CI green; download signed v2.1 APK.
- Device QA after the phone is free: onboarding pages, settings QR/copy, removal of pairing tab, no false health, no draggable marker, Pro still works. Force-stop own app when done.

## Acceptance
- No `fetch(` / `SyncApiService` / `PairingService` references remain in `src`.
- No pairing tab in UI.
- Onboarding appears once, replayable from Settings.
- Store URL copies and QR scans to `https://play.google.com/store/apps/details?id=com.kidguard.app`.
- CI green; device report with artifacts.
