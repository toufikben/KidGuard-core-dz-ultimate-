# KidGuard Pro + UI redesign — design spec

Date: 2026-11-29
Status: approved in chat — awaiting written-spec review
Repo: `toufikben/KidGuard-core-dz-ultimate-`, branch `main`
App: `com.kidguard.app`, v1.6 / versionCode 7 → next release v2.0 / versionCode 8

## 1. Intent and constraints

Deliver a paid Pro tier (monthly / yearly / lifetime), a local 21-day trial, locked *advanced extras only*, and fix two UI defects the user found on device:

- **D-NAV-1 (confirmed):** tapping «مركز الحماية» replaces `<ParentDashboard>` with `<ProtectionCenter>` (`src/App.tsx:899`), removing the tab bar. Hardware back is the only way out. Must keep the parent tab bar mounted at all times.
- **D-UI-2:** both the parent dashboard and the Protection Center need a full visual pass.

Hard constraints (unchanged from prior work):

- Builds only via GitHub Actions. No local builds.
- Audience: parents/adults, 18+. No stalkerware, no covert surveillance, no mic/camera/audio capture, no hidden mode, no Device Owner/Kiosk.
- Local-only enforcement path: local `PolicyBundle` (stored in encrypted storage), no network in the decision path, `expiresAt`; no remote signature verification — the PIN gate protects edits on-device.
- Play policy: digital subscriptions must use Play Billing. Data safety + subscription terms + restore purchases are mandatory. Store copy must not claim «uninstall-proof», «cannot be disabled», «hidden mode», or guaranteed recovery/prevention of abduction.
- Entitlement gating must never remove or degrade core safety functions for non-payers.

## 2. Navigation fix (first implementation slice)

### Current behavior (grounded)
`src/App.tsx:899`:
```
role === 'PARENT' && parentActiveTab === 'protection'
  ? <ProtectionCenter ... />
  : role === 'PARENT'
    ? <ParentDashboard activeTab={parentActiveTab} onTabChange={setParentActiveTab} ... />
    : <ChildView ... />
```
ParentDashboard owns the tab bar (`src/components/ParentDashboard.tsx:363-437`) and only renders content for `map | zones | alerts | health | pairing` (`:443-598`). It has no `protection` content branch. Hardware back resets `parentActiveTab` to `'map'` (`src/App.tsx:544`).

### Target behavior
1. `App.tsx` always mounts `<ParentDashboard>` when `role === 'PARENT'`. Pass a new optional slot `protectionSlot?: React.ReactNode` (or equivalent) that renders when `activeTab === 'protection'`.
2. `ParentDashboard` renders the tab bar for all seven tabs including `protection`, and renders the slot instead of its own per-tab content when `activeTab === 'protection'`.
3. `ProtectionCenter` gains an optional `onBack?: () => void` and renders a visible «← لوحة الوالد» button in its header (plus internal four-tab nav).
4. Back button behavior unchanged: `parentActiveTab !== 'map'` → `'map'`. From protection, one hardware back returns to map. In-app «back» returns to map too.
5. Ledger IDs S-15 (Protection Center), C-52 (tabs) and hardware-back scenario SC-15 must be updated to expect persistent tab bar.

## 3. UI redesign

No new component library. Tailwind + existing lucide icons only.

### Design tokens (shared)
- Surfaces: `bg-slate-900/950` with `border-slate-800` for parent dark cards; `bg-white` / `border-slate-200` with dark variants for Protection Center light cards. Both stay in their existing theme; unify spacing, not palette.
- Radius: `rounded-2xl` for cards, `rounded-xl` for buttons/inputs, `rounded-full` for badges.
- Touch targets: `min-h-[44px]` on every button/link/toggle.
- Spacing grid: `space-y-4` between sections, `gap-3` inside grids, `p-4`/`p-5` card padding.
- Typography: section title `text-base sm:text-lg font-bold`, body `text-xs sm:text-sm`, meta `text-[11px]`.
- RTL: explicit `dir="rtl"` on Arabic text containers; icons use `shrink-0`; no `text-left` assumption.
- Every list has empty state, loading state (where async), and error/fail-open state. Keep all existing `C-*` labels and test-facing strings intact where possible; add `aria-label` to icon-only controls.

### 3.1 Parent dashboard
- Sticky status header: child name, state badge, last-location age + accuracy, battery, GPS confidence, risk score.
- Incident panel: unchanged state machine, but headline switches between «وضع متابعة حادثة الحماية» (active) and «أدوات الاستجابة والطوارئ» (idle). Keep manual start/close, check-in `EXPIRED`.
- Quick actions grid: siren, ping location, call parent, ResponseCenter. No microphone button (removed permanently).
- Tab bar: sticky (`sticky top-0 z-20`) with horizontal scroll, active tab clearly colored, count badges preserved.
- Tab content: map / zones / alerts / health / pairing / protection slot. Use card sections with icon + heading + one-line description.
- Modals (safe zone, PIN, settings) stay reachable from their tabs.

### 3.2 Protection Center
- Header: back button (above), title/subtitle, policy expiry badge, renew, save state badge. Wrap on narrow screens.
- Transparency notice: collapsible `<details>`-like disclosure (still visible by default; never hidden behind paywall).
- Four tabs with counts: apps / web / schedules / gate. Use the existing `Tab` type.
- App picker sheet: search input, installed-app list with icon + package, checkbox-like selection, empty/loading states.
- Bonus request card: approve/deny, per-day expiry already fixed (padded day key).
- Watch signals + health snapshot + optional Device Admin card: low-rate polling 15 s (already added), real state only — no hardcoded `protectionActive` or `microphone`.
- Safe area padding: `pb-[env(safe-area-inset-bottom)]` on the scroll container.

## 4. Pro subscription (Approach A — Play Billing only)

### 4.1 Products (created manually in Play Console by the owner)
| ID | Type | Price (suggested, DZD/USD per Play) | Notes |
|---|---|---|---|
| `pro_monthly` | subscription | monthly | cancel anytime |
| `pro_yearly` | subscription | yearly | ~2 months free vs monthly |
| `pro_lifetime` | one-time | one-off | «دائم» = permanent unlock, not recurring |

The owner must add subscription terms URL and enable restore. No server-side verification in v2.0 (documented residual risk: local entitlement can be tampered with on a rooted device; core safety functions are unaffected because they are never gated).

### 4.2 Native bridge
New `android/app/src/main/java/com/kidguard/app/KidGuardBillingPlugin.java`:
- `@CapacitorPlugin(name = "KidGuardBilling")`
- Methods:
  - `getProducts()` → `BillingClient.queryProductDetailsAsync` for the three IDs (SUBS + INAPP).
  - `purchase(planId)` → `launchBillingFlow` from current activity; emits `purchaseUpdated` event on success.
  - `restore()` → `queryPurchasesAsync` for SUBS + INAPP; returns owned SKUs.
  - `acknowledgeIfNeeded(purchase)` inside `onPurchasesUpdated`; consume not used.
- Dependency: Play Billing Library added to `android/app/build.gradle.kts` (version pinned in CI-compatible way). ProGuard/R8 rules if needed.
- No new internet permission is required (existing app already has INTERNET for maps/offline queue); entitlement decisions never call network.

### 4.3 TS state machine
`src/services/EntitlementService.ts` (singleton), persisted via existing `SecureStore`:
```ts
type Plan = 'monthly' | 'yearly' | 'lifetime' | null;
type EntitlementStatus = 'TRIAL' | 'ACTIVE' | 'GRACE' | 'EXPIRED' | 'NONE';
interface EntitlementState {
  status: EntitlementStatus;
  plan: Plan;
  trialStartedAt: number;   // first launch, encrypted, monotonic clock + wall clock
  trialEndsAt: number;      // trialStartedAt + 21*24h
  expiresAt: number | null; // from BillingClient, null for lifetime
  graceUntil: number | null;
}
```
- `isPro` is **derived**, never persisted: `TRIAL` (while now < trialEndsAt) | `ACTIVE` | `GRACE` | `lifetime` → true; `EXPIRED`/`NONE` → false.
- Trial: written on first launch (`SecureStore`), survives reinstall only if backup rules allow (they don't — `allowBackup=false`, documented). Reset if secure store is wiped.
- `GRACE` from BillingClient `SUBS_STATUS_GRACE_PERIOD`; `EXPIRED` after grace ends or cancellation effective date passes. Lifetime never expires.
- Offline: `isPro` uses cached encrypted state; no network call in the gate path. Restore requires network (expected).
- Clock rollback: use `Math.max(Date.now(), lastSeenWallClock)` persisted; if wall clock is behind persisted value by >24 h, keep previous status and log a local warning. Never silently grant Pro.

### 4.4 Gated extras (only these)
1. More than 3 safe zones (free tier keeps 3).
2. Advanced schedules (more than 2 windows/rules per day).
3. Custom SafeSearch domains (base sinkhole list stays free).
4. Incident timeline export — F-1 fix: replace WebView `blob:` download with a native share bridge (`ACTION_CREATE_DOCUMENT` / `MediaStore`), gated behind Pro. Free users see an upsell, not a fake success.
5. Extended watch-signal history (>20 events).
6. Themes + custom child display name beyond default.

Explicitly **never gated**: location, SOS, geofence alerts (within free quota), app blocking, VPN web filter, basic schedules, check-in, incident mode, emergency numbers, safety guidance, PIN gate, disclosures.

### 4.5 Paywall UI
- New `src/components/ProScreen.tsx` with three plan cards, trial countdown, restore button, current status badge, and a clear cancel/refund note. Available from parent tab `settings` and from each gated control.
- Copy in ar/fr/en via `src/translations/index.ts`. No forbidden claims. Payment sheet handled by Play System UI, not in-app card fields.
- When trial ends: non-destructive banner in parent dashboard; gated extras become read-only with an upsell link; existing data remains.

## 5. Testing

- Unit tests (`tests/entitlement.test.ts`): trial boundaries (0 d, 20 d 23 h, 21 d), clock rollback, GRACE window, EXPIRED, lifetime, restore mapping, derived `isPro`.
- Extend `tests/decision-engine.test.ts` if any policy gate consults entitlement (none should for core rules).
- `npm run lint`, `npm test`, `npx tsx tests/decision-engine.test.ts` local (these are analysis, not product builds).
- Build via GitHub Actions only. Device QA after owner says the phone is free again: navigation fix (D-NAV-1), both UI passes, paywall states, gated extras, restore, and F-1 native share.
- Update `qa/00-coverage-ledger.md`: S-22 Pro screen, C-58..C-64 plan buttons/restore/gated controls, R-15 entitlement→gated extras, SC-16 trial→EXPIRED, SC-17 purchase→restore→expiry.
- `qa/05-qa-report.md` gains a v2.0 verification section; never mark PASS without artifacts.

## 6. Store / compliance updates

- `store-assets/PLAY-LISTING-COPY.md`: add Pro section in ar/fr/en — 21-day trial, three plans, cancel anytime, restore, what stays free. No guaranteed-outcome claims.
- `privacy-policy.html`: add one line — purchase status stored encrypted on-device; no payment card data handled by the app (Play processes payments).
- `metadata.json`: add `monetization`, `subscriptions`, `trialDays: 21` if schema allows; keep audience 18+, `child_monitoring`, no mic/Gemini claims.
- Play Console manual items remain: product setup, subscription terms URL, public HTTPS privacy URL, Accessibility demo video, Data safety, signed AAB upload.

## 7. Out of scope for this spec

- Server-side receipt verification / cross-device sync of entitlement (future phase).
- Changing core policy enforcement to require Pro (explicitly forbidden).
- New analytics SDKs or ads.
- Regenerating screenshots (separate capture task once v2.0 UI is on device).

## 8. Acceptance criteria

- D-NAV-1 fixed: parent tab bar visible on all seven parent tabs; in-app back and hardware back both work.
- Both screens pass the UI token checklist on 720px portrait with RTL Arabic, no clipped text, all targets ≥44px.
- Trial exactly 21 days; expiry non-destructive; no core feature gated for free users.
- Three Play products wired; purchase/restore/GRACE/EXPIRED/lifetime covered by tests.
- F-1 fixed: timeline export actually writes/shares a file; no false success message.
- CI green; device QA report with artifact paths; device released to Launcher after testing.
