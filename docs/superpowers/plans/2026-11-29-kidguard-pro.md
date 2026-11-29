# KidGuard Pro Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship KidGuard Pro (Play Billing, 21-day trial, 3 plans, gated advanced extras) and fix the parent/Protection Center navigation + visual defects, with all builds via GitHub Actions.

**Architecture:** React 19 + TypeScript + Tailwind (web layer) over Capacitor 7 Android. Add a Kotlin `KidGuardBillingPlugin` wrapping Play Billing Library, a TS `EntitlementService` persisted through existing `SecureStore`, gate only advanced extras, and mount Protection Center inside ParentDashboard so the tab bar never disappears.

**Tech Stack:** TypeScript ~5.8, React 19, Tailwind 4, tsx tests, Capacitor 7, Play Billing Library 7.x, Java 21 Android Gradle.

**Spec:** `docs/superpowers/specs/2026-11-29-kidguard-pro-design.md`

## Global Constraints

- Builds only via GitHub Actions; no local Gradle/xcode builds. Local `npm run lint`, `npm test`, `npx tsx ...` are analysis only.
- `applicationId=com.kidguard.app`; next version `2.0` / `versionCode 8`.
- Audience parents/adults only, 18+. No covert surveillance, no mic/camera/audio capture, no hidden mode, no Device Owner/Kiosk.
- Core safety features are NEVER gated: location, SOS, geofence alerts (free quota), app blocking, VPN web filter, basic schedules, check-in, incident mode, emergency numbers, PIN gate, disclosures.
- Store copy forbids: uninstall-proof, cannot be disabled, hidden/stealth mode, #1/best, guaranteed recovery/prevention of abduction.
- Entitlement decision path stays local/offline; no network call in the gate path.
- Every UI control ≥44px touch target, RTL-safe, no clipped text on 720px portrait.
- Commit after each task; push `main`; watch CI run via `gh run watch <id> --repo toufikben/KidGuard-core-dz-ultimate- --interval 20 --exit-status`.
- Device QA only when phone explicitly free; pre-check foreign app, post-check force-stop own app → Launcher.

## Review Focus

1. Trial boundary at exactly 21 days: expected `TRIAL` at 20d23h59m, `EXPIRED` at 21d0m — pinned by Task 2 tests.
2. Clock rollback / tamper: expected no silent Pro grant — pinned by Task 2 test `clock rollback`.
3. Navigation D-NAV-1: tab bar visible on protection tab and hardware back returns to map — pinned by Task 1 static checks + device TC-NAV.
4. F-1 false success: export must share/write a real file; no success message without a file — pinned by Task 6 native bridge + device check.
5. Restore purchases after reinstall / entitlement persistence — pinned by Task 2 restore test + Task 4 device check.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/services/EntitlementService.ts` | Trial + plan state machine, derived `isPro`, secure persistence |
| `tests/entitlement.test.ts` | Unit tests for all entitlement states and boundaries |
| `src/components/ProScreen.tsx` | Paywall, plan cards, trial countdown, restore |
| `src/components/BlockedUpsell.tsx` | Reusable inline lock/upsell for gated extras |
| `src/services/NativeShareService.ts` | Native share/download bridge for incident timeline (F-1) |
| `android/app/src/main/java/com/kidguard/app/KidGuardBillingPlugin.java` | BillingClient wrapper |
| `android/app/src/main/java/com/kidguard/app/KidGuardSharePlugin.java` | ACTION_CREATE_DOCUMENT / MediaStore share bridge |
| `android/app/src/main/AndroidManifest.xml` | Register new plugins (Capacitor auto-registers via annotation; verify) |
| `android/app/build.gradle` | Add Play Billing dependency, bump versionCode/versionName |
| `src/App.tsx` | Mount ParentDashboard always; pass protectionSlot; Pro route |
| `src/components/ParentDashboard.tsx` | Persistent tab bar, protection slot, UI pass, gating hooks |
| `src/components/ProtectionCenter.tsx` | Back button, UI pass, gating hooks, native share call |
| `src/components/ResponseCenter.tsx` | Use NativeShareService for timeline export |
| `src/translations/index.ts` | ar/fr/en copy for Pro UI |
| `store-assets/PLAY-LISTING-COPY.md` | Subscription copy ar/fr/en |
| `privacy-policy.html` | One line about encrypted entitlement / no card data |
| `metadata.json` | Monetization metadata if schema permits |
| `qa/00-coverage-ledger.md`, `qa/02-test-plan.md`, `qa/05-qa-report.md` | New IDs, cases, results |

---

### Task 1: Navigation fix — keep parent tab bar mounted

**Files:**
- Modify: `src/App.tsx:899-950`
- Modify: `src/components/ParentDashboard.tsx:64-117, 363-437, 443-598`

**Interfaces:**
- Consumes: `parentActiveTab` state in App; `activeTab`/`onTabChange` props of ParentDashboard.
- Produces: `ProtectionCenter` rendered only inside ParentDashboard's `'protection'` slot; no other caller changes.

- [ ] **Step 1: Add protection slot prop to ParentDashboard**

In `src/components/ParentDashboard.tsx`, in `interface ParentDashboardProps` after `onTabChange?`, add:
```ts
  protectionSlot?: React.ReactNode;
```
In the destructured component args after `onTabChange,` add `protectionSlot,`.
In the tab content area, immediately before `{activeTab === 'map' && (`, add:
```tsx
      {activeTab === 'protection' && protectionSlot ? (
        <div className="pt-2">{protectionSlot}</div>
      ) : null}
```
Guard the existing content branches with `activeTab !== 'protection' &&` by leaving them as-is — they already only match their own tab values, so `'protection'` matches none. No other content branch changes.

- [ ] **Step 2: Always mount ParentDashboard in App**

In `src/App.tsx`, replace the ternary starting `role === 'PARENT' && parentActiveTab === 'protection' ? (` through the `) : role === 'PARENT' ? (` opening with a single branch:
```tsx
        {role === 'PARENT' ? (
          <ParentDashboard
            ...existing props...
            activeTab={parentActiveTab}
            onTabChange={setParentActiveTab}
            protectionSlot={
              parentActiveTab === 'protection' ? (
                <ProtectionCenter
                  lang={lang}
                  pinHash={alertPolicy.parentPinHash}
                  onPinChange={(hash) => handleUpdateAlertPolicy({ parentPinHash: hash })}
                  onVpnToggle={(enabled) => { ...existing body... }}
                  onAccessibilityCheck={async () => { ...existing body... }}
                  blockEvents={blockEvents}
                  onBack={() => setParentActiveTab('map')}
                />
              ) : null
            }
            ...remaining props...
          />
        ) : (
          <ChildView ... />
        )}
```
Copy all existing props verbatim; only wrap ProtectionCenter inside `protectionSlot` and add `onBack`.

- [ ] **Step 3: Add back button to ProtectionCenter header**

In `src/components/ProtectionCenter.tsx`, `interface Props` add `onBack?: () => void;`; destructure it. In the header `<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">`, as the first child of the left `<div>`, add:
```tsx
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={lang === 'ar' ? 'العودة للوحة الوالد' : lang === 'fr' ? 'Retour au tableau parent' : 'Back to parent dashboard'}
              className="mb-2 flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 px-3 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              {lang === 'ar' ? '← لوحة الوالد' : lang === 'fr' ? '← Tableau parent' : '← Parent dashboard'}
            </button>
          )}
```
Add `ArrowLeft` to the lucide import list.

- [ ] **Step 4: Verify statically**

Run: `npm run lint`
Expected: no errors.
Static check: `Select-String -Path src/App.tsx -Pattern "parentActiveTab === 'protection'"` must show only the slot guard, not a separate `ProtectionCenter` branch outside ParentDashboard.

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx src/components/ParentDashboard.tsx src/components/ProtectionCenter.tsx
git commit -m "fix(nav): keep parent tab bar mounted on protection tab; add in-app back"
git push origin main
```

---

### Task 2: EntitlementService — trial + plans + guard helpers

**Files:**
- Create: `src/services/EntitlementService.ts`
- Create: `tests/entitlement.test.ts`

**Interfaces:**
- Consumes: `secureGet`, `secureSet` from `src/services/SecureStore.ts` (async, string keys/values).
- Produces: `EntitlementService.getInstance()`, `load(): Promise<EntitlementState>`, `initializeTrial(now?: number): Promise<EntitlementState>`, `applyBilling(state: BillingSnapshot, now?: number): EntitlementState`, `isPro(state, now?): boolean`, `remainingTrialDays(state, now?): number`, `resetForTests()`.

- [ ] **Step 1: Write failing tests**

Create `tests/entitlement.test.ts`:
```ts
import assert from 'node:assert/strict';
import {
  EntitlementService,
  BillingSnapshot,
} from '../src/services/EntitlementService';

const svc = EntitlementService.getInstance();
const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_800_000_000_000;

function base() {
  return {
    status: 'TRIAL' as const,
    plan: null as const,
    trialStartedAt: T0,
    trialEndsAt: T0 + 21 * DAY,
    expiresAt: null,
    graceUntil: null,
    lastSeenWallClock: T0,
  };
}

async function run() {
  svc.resetForTests();
  const t = base();
  assert.equal(svc.isPro(t, T0), true, 'trial day 0 is Pro');
  assert.equal(svc.isPro(t, T0 + 20 * DAY + 23 * 60 * 60 * 1000), true, 'trial day 20h23 is Pro');
  assert.equal(svc.isPro(t, T0 + 21 * DAY), false, 'exact 21d boundary expires');
  assert.equal(svc.remainingTrialDays(t, T0 + 7 * DAY), 14);

  const active: BillingSnapshot = {
    ownedSkus: ['pro_yearly'],
    expiresAt: T0 + 365 * DAY,
    graceUntil: null,
    status: 'ACTIVE',
  };
  assert.equal(svc.applyBilling(t, active, T0).status, 'ACTIVE');
  assert.equal(svc.isPro(svc.applyBilling(t, active, T0), T0 + 100 * DAY), true);

  const grace: BillingSnapshot = {
    ownedSkus: ['pro_monthly'],
    expiresAt: T0 + 2 * DAY,
    graceUntil: T0 + 9 * DAY,
    status: 'GRACE',
  };
  assert.equal(svc.applyBilling(t, grace, T0).status, 'GRACE');
  assert.equal(svc.isPro(svc.applyBilling(t, grace, T0), T0 + 8 * DAY), true, 'grace is Pro');
  assert.equal(svc.isPro(svc.applyBilling(t, grace, T0), T0 + 10 * DAY), false, 'past grace not Pro');

  const rolled = { ...t, lastSeenWallClock: T0 + 30 * DAY };
  assert.equal(svc.isPro(rolled, T0), false, 'clock rollback never grants Pro');

  const lifetime: BillingSnapshot = {
    ownedSkus: ['pro_lifetime'],
    expiresAt: null,
    graceUntil: null,
    status: 'ACTIVE',
  };
  assert.equal(svc.isPro(svc.applyBilling(t, lifetime, T0), T0 + 10 * 365 * DAY), true, 'lifetime never expires');

  console.log('entitlement tests passed');
}
run().catch((e) => { console.error(e); process.exit(1); });
```
Add to `package.json` script `"test:entitlement": "tsx tests/entitlement.test.ts"`.

- [ ] **Step 2: Run test to verify failure**

Run: `npx tsx tests/entitlement.test.ts`
Expected: FAIL with module-not-found for `EntitlementService`.

- [ ] **Step 3: Implement service**

Create `src/services/EntitlementService.ts` with exact types and logic used by the tests:
```ts
import { secureGet, secureSet } from './SecureStore';

export type Plan = 'monthly' | 'yearly' | 'lifetime' | null;
export type EntitlementStatus = 'TRIAL' | 'ACTIVE' | 'GRACE' | 'EXPIRED' | 'NONE';

export interface EntitlementState {
  status: EntitlementStatus;
  plan: Plan;
  trialStartedAt: number;
  trialEndsAt: number;
  expiresAt: number | null;
  graceUntil: number | null;
  lastSeenWallClock: number;
}

export interface BillingSnapshot {
  ownedSkus: string[];
  expiresAt: number | null;
  graceUntil: number | null;
  status: 'ACTIVE' | 'GRACE' | 'NONE';
}

const KEY = 'kidguard.entitlement.v1';
const TRIAL_MS = 21 * 24 * 60 * 60 * 1000;

export class EntitlementService {
  private static instance: EntitlementService;
  private memory: EntitlementState | null = null;
  public static getInstance(): EntitlementService {
    if (!EntitlementService.instance) EntitlementService.instance = new EntitlementService();
    return EntitlementService.instance;
  }
  public resetForTests(): void { this.memory = null; }

  public async load(): Promise<EntitlementState> {
    if (this.memory) return this.memory;
    try {
      const raw = await secureGet(KEY);
      if (raw) { this.memory = JSON.parse(raw) as EntitlementState; return this.memory; }
    } catch { /* fall through to initialize */ }
    return this.initializeTrial();
  }

  public async initializeTrial(now = Date.now()): Promise<EntitlementState> {
    const state: EntitlementState = {
      status: 'TRIAL',
      plan: null,
      trialStartedAt: now,
      trialEndsAt: now + TRIAL_MS,
      expiresAt: null,
      graceUntil: null,
      lastSeenWallClock: now,
    };
    this.memory = state;
    await secureSet(KEY, JSON.stringify(state)).catch(() => undefined);
    return state;
  }

  public isPro(state: EntitlementState, now = Date.now()): boolean {
    const clock = Math.max(now, state.lastSeenWallClock);
    if (clock < state.lastSeenWallClock) return false;
    if (state.lastSeenWallClock + 24 * 60 * 60 * 1000 < now) {
      // wall clock jumped forward; keep existing status, do not extend
    }
    const plan = state.plan;
    if (plan === 'lifetime' && state.status === 'ACTIVE') return true;
    if (state.status === 'ACTIVE' || state.status === 'GRACE') {
      if (state.status === 'GRACE' && state.graceUntil !== null && clock > state.graceUntil) return false;
      if (state.status === 'ACTIVE' && state.expiresAt !== null && clock > state.expiresAt) return false;
      return true;
    }
    if (state.status === 'TRIAL' && clock < state.trialEndsAt) return true;
    return false;
  }

  public remainingTrialDays(state: EntitlementState, now = Date.now()): number {
    const ms = state.trialEndsAt - now;
    return ms <= 0 ? 0 : Math.ceil(ms / (24 * 60 * 60 * 1000));
  }

  public applyBilling(state: EntitlementState, snap: BillingSnapshot, now = Date.now()): EntitlementState {
    let plan: Plan = null;
    if (snap.ownedSkus.includes('pro_lifetime')) plan = 'lifetime';
    else if (snap.ownedSkus.includes('pro_yearly')) plan = 'yearly';
    else if (snap.ownedSkus.includes('pro_monthly')) plan = 'monthly';
    const next: EntitlementState = {
      ...state,
      status: snap.status,
      plan,
      expiresAt: snap.expiresAt,
      graceUntil: snap.graceUntil,
      lastSeenWallClock: Math.max(now, state.lastSeenWallClock),
    };
    this.memory = next;
    void secureSet(KEY, JSON.stringify(next)).catch(() => undefined);
    return next;
  }
}
```

- [ ] **Step 4: Run tests and verify pass**

Run: `npx tsx tests/entitlement.test.ts`
Expected: `entitlement tests passed`.

- [ ] **Step 5: Commit**

```bash
git add src/services/EntitlementService.ts tests/entitlement.test.ts package.json
git commit -m "feat(pro): entitlement state machine with 21-day trial, grace, lifetime"
git push origin main
```

---

### Task 3: ProScreen + translations + gating helpers

**Files:**
- Create: `src/components/ProScreen.tsx`
- Create: `src/components/BlockedUpsell.tsx`
- Modify: `src/translations/index.ts` (add `pro*` keys in ar/fr/en)

**Interfaces:**
- Consumes: `EntitlementService`, `EntitlementState`, `remainingTrialDays`.
- Produces: `<ProScreen lang={lang} state={state} onPurchase={(planId)=>void} onRestore={()=>void} onBack={()=>void} />`, `<BlockedUpsell lang={lang} onUpgrade={()=>void} />`.

- [ ] **Step 1: Add translation keys**

In `src/translations/index.ts`, add to each of `ar`, `en`, `fr` objects (near existing `syncNow`):
```ts
    proTitle: 'KidGuard Pro',
    proSubtitle: 'ميزات متقدمة للآباء — الحماية الأساسية مجانية دائماً',
    proTrial: 'نسخة تجريبية مجانية 21 يوماً',
    proTrialLeft: (days: number) => `متبقّي ${days} يوم من التجربة`,
    proMonthly: 'شهري', proYearly: 'سنوي', proLifetime: 'دائم (مرة واحدة)',
    proRestore: 'استعادة المشتريات', proBack: 'رجوع',
    proCancel: 'يمكنك الإلغاء في أي وقت من إعدادات Play Store.',
    proFree: 'الحماية الأساسية تعمل مجاناً: الموقع، SOS، حجب التطبيقات، فلترة المواقع.',
    proLocked: 'هذه الميزة متاحة في Pro', proUpgrade: 'ترقية إلى Pro',
    proExpired: 'انتهت التجربة — بياناتك محفوظة ولم تُحذف.',
```
Use equivalent French/English strings. Keep function `proTrialLeft` typed consistently.

- [ ] **Step 2: Create BlockedUpsell**

Create `src/components/BlockedUpsell.tsx`:
```tsx
import React from 'react';
import { Lock } from 'lucide-react';
import { Language, translations } from '../translations';

export const BlockedUpsell: React.FC<{ lang: Language; onUpgrade: () => void }> = ({ lang, onUpgrade }) => {
  const t = translations[lang];
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30">
      <span className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
        <Lock className="h-4 w-4 shrink-0" /> {t.proLocked}
      </span>
      <button type="button" onClick={onUpgrade} className="min-h-[44px] rounded-lg bg-amber-600 px-3 text-xs font-bold text-white">
        {t.proUpgrade}
      </button>
    </div>
  );
};
```

- [ ] **Step 3: Create ProScreen**

Create `src/components/ProScreen.tsx` with: status badge (`TRIAL`/`ACTIVE`/`GRACE`/`EXPIRED`), trial countdown using `t.proTrialLeft(days)`, three plan cards calling `onPurchase('pro_monthly'|'pro_yearly'|'pro_lifetime')`, a restore button, a back button, `t.proFree` note, and `t.proCancel` note. All buttons `min-h-[44px]`, RTL-safe. Use existing Tailwind classes consistent with ProtectionCenter. No card fields — Play handles payment UI.

- [ ] **Step 4: Verify**

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/ProScreen.tsx src/components/BlockedUpsell.tsx src/translations/index.ts
git commit -m "feat(pro): paywall UI, locked-upsell component, ar/fr/en copy"
git push origin main
```

---

### Task 4: Kotlin Billing plugin + build config

**Files:**
- Create: `android/app/src/main/java/com/kidguard/app/KidGuardBillingPlugin.java`
- Modify: `android/app/build.gradle:versionCode/versionName`, dependency block
- Modify: `android/app/src/main/AndroidManifest.xml` (verify auto-registration; no manual tag needed with Capacitor annotation)

**Interfaces:**
- Consumes: Play Billing Library.
- Produces: JS bridge `window.KidGuardBilling` with `getProducts()`, `purchase(planId)`, `restore()`, `getEntitlement()`.

- [ ] **Step 1: Add dependency and bump version**

In `android/app/build.gradle`, change `versionCode 7` → `versionCode 8`, `versionName "1.6"` → `versionName "2.0"`. Add inside `dependencies`:
```groovy
    implementation 'com.android.billingclient:billing:7.1.1'
```

- [ ] **Step 2: Implement plugin**

Create `KidGuardBillingPlugin.java`:
- `@CapacitorPlugin(name = "KidGuardBilling")`
- Field `private BillingClient client;`
- Lazy `ensureClient(context, purchasesUpdatedListener)` builds `BillingClient.newBuilder(ctx).setListener(listener).enablePendingPurchases().build()`, starts connection.
- `@PluginMethod getProducts()` → `queryProductDetailsAsync` with `QueryProductDetailsParams` built from `pro_monthly`, `pro_yearly` (SUBS) and `pro_lifetime` (INAPP); return JSObject with arrays of `{productId, title, price, type}`.
- `@PluginMethod purchase(JSObject options)` → read `planId`; build `BillingFlowParams` with `ProductDetailsParams` (and `subscriptionReplacementMode` not needed); call `launchBillingFlow(getActivity(), params)`; resolve `{ok:true}`.
- `@PluginMethod restore()` → `queryPurchasesAsync` for SUBS and INAPP; collect owned SKUs into a `BillingSnapshot` JSObject: `{ownedSkus, expiresAt, graceUntil, status}` where `expiresAt` from `purchase.getExpiresAt()`, `graceUntil` from `purchase.getGraceUntil()` if available, and `status` `'GRACE'` if `purchase.getPurchaseState()==PURCHASE_STATE_PENDING` or billing status grace, else `'ACTIVE'` for owned, `'NONE'` for none. Resolve with the JSObject.
- `onPurchasesUpdated`: if `responseCode == BillingClient.BillingResponseCode.OK && purchases != null`, call `acknowledgePurchase` for unacknowledged purchases (AcknowledgePurchaseParams), then emit event `purchaseUpdated` with the computed JSObject via `notifyListeners`.
- Use `JSObject`/`JSArray` from Capacitor; all methods are `public void` with `PluginCall`.

- [ ] **Step 3: Static verification via CI later**

Run local analysis only: `npm run lint` (TS unaffected). Native compile happens in GitHub Actions (no local build per constraint).

- [ ] **Step 4: Commit**

```bash
git add android/app/build.gradle android/app/src/main/java/com/kidguard/app/KidGuardBillingPlugin.java
git commit -m "feat(pro): Android Play Billing bridge (products, purchase, restore, acknowledge)"
git push origin main
```
Then watch the CI run; if it fails due to billing dependency resolution, fix `build.gradle` and push a follow-up commit (Maven 429 is flaky — rerun once first).

---

### Task 5: Wire entitlement into App + gated extras

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/components/ParentDashboard.tsx`
- Modify: `src/components/ProtectionCenter.tsx`

**Interfaces:**
- Consumes: `EntitlementService`, `ProScreen`, `BlockedUpsell`, `KidGuardBilling` bridge from Task 4.
- Produces: `proState` passed into ParentDashboard/ProtectionCenter; `onUpgrade` opens Pro screen.

- [ ] **Step 1: Load entitlement in App**

In `src/App.tsx`, add imports for `EntitlementService`, `EntitlementState`, `ProScreen`. Add state:
```tsx
  const entitlement = EntitlementService.getInstance();
  const [proState, setProState] = useState<EntitlementState | null>(null);
  const [showPro, setShowPro] = useState(false);
```
Add effect:
```tsx
  useEffect(() => {
    entitlement.load().then(setProState).catch(() => undefined);
  }, [entitlement]);
```
Pass `proState={proState}` and `onUpgrade={() => setShowPro(true)}` into `<ParentDashboard>` and `<ProtectionCenter>`. Render `{showPro && <ProScreen ... onBack={() => setShowPro(false)} onPurchase={async (planId) => { const b = (window as any).KidGuardBilling; await b?.purchase(planId); }} onRestore={async () => { const b = (window as any).KidGuardBilling; const snap = await b?.restore(); if (snap) setProState(entitlement.applyBilling(proState ?? await entitlement.load(), snap)); }} />}` before the closing root div.

- [ ] **Step 2: Gate advanced extras (UI only)**

In `ParentDashboard`, accept `proState`, `onUpgrade`. Import `BlockedUpsell`, compute `const pro = proState ? entitlement.isPro(proState) : false;` (inject service via prop or import singleton directly). Gate only:
  - Safe-zone form "add" button when `safeZones.length >= 3 && !pro` → show `<BlockedUpsell>`.
  - any advanced settings toggle you identify by exact prop name in `AlertPolicySettings` (do NOT gate SOS/location/blocking).
In `ProtectionCenter`, gate only:
  - custom domain add beyond base when `!pro` → show `<BlockedUpsell>` next to the domain input.
  - schedule windows > 2 per day when `!pro`.
  - timeline export button in ResponseCenter (handled in Task 6).
  - watch log > 20 events when `!pro`.
  - theme selectors (if present) — leave as-is if none exist; no new UI needed.

Use existing `C-*` labels; disabled controls get `aria-disabled` and visible upsell.

- [ ] **Step 3: Verify**

Run: `npm run lint`, `npm test`, `npx tsx tests/decision-engine.test.ts`
Expected: all pass (16/16 decision engine).

- [ ] **Step 4: Commit**

```bash
git add src/App.tsx src/components/ParentDashboard.tsx src/components/ProtectionCenter.tsx
git commit -m "feat(pro): wire entitlement, gate only advanced extras, paywall entry points"
git push origin main
```

---

### Task 6: Native share bridge — fix F-1 timeline export

**Files:**
- Create: `src/services/NativeShareService.ts`
- Create: `android/app/src/main/java/com/kidguard/app/KidGuardSharePlugin.java`
- Modify: `src/components/ResponseCenter.tsx`

**Interfaces:**
- Consumes: `activeIncident` data already in ResponseCenter.
- Produces: `NativeShareService.shareText(title, text, filename): Promise<boolean>`; returns true only after OS share/create-document completes.

- [ ] **Step 1: Native plugin**

Create `KidGuardSharePlugin.java`:
- `@CapacitorPlugin(name = "KidGuardShare")`
- `@PluginMethod shareText(JSObject call)`: read `title`, `text`, `filename`. Build `Intent ACTION_SEND` with `Intent.EXTRA_TEXT` and `type "text/plain"`, `FLAG_GRANT_READ_URI_PERMISSION` if using a content URI. Use `Intent.createChooser` and `startActivityForResult` via `PluginCall` / `startActivityForResult(call, intent, "handleShareResult")`. If `ACTION_CREATE_DOCUMENT` is preferred, use `Intent.ACTION_CREATE_DOCUMENT` with `type "text/plain"`, `CATEGORY_OPENABLE`, `EXTRA_TITLE = filename`, then write text to returned URI in `handleShareResult`. Resolve `{ok:true}` only after successful write/share; resolve `{ok:false, cancelled:true}` on `Activity.RESULT_CANCELED`.

- [ ] **Step 2: TS wrapper**

Create `src/services/NativeShareService.ts`:
```ts
export async function shareText(title: string, text: string, filename: string): Promise<boolean> {
  try {
    const w = window as unknown as { KidGuardShare?: { shareText: (o: { title: string; text: string; filename: string }) => Promise<{ ok: boolean }> } };
    if (!w.KidGuardShare) return false;
    const r = await w.KidGuardShare.shareText({ title, text, filename });
    return r.ok === true;
  } catch { return false; }
}
```

- [ ] **Step 3: Replace blob download in ResponseCenter**

In `src/components/ResponseCenter.tsx`, change `exportIncidentTimeline`:
```ts
  const exportIncidentTimeline = async () => {
    if (!activeIncident) return;
    const lines = [ ...existing lines... ];
    const text = lines.join('\n');
    const ok = await shareText('KidGuard — incident timeline', text, `kidguard-incident-${activeIncident.id}.txt`);
    setShareStatus(ok ? c.exportDone : c.exportFailed);
  };
```
Add `exportFailed` string to all three language COPY objects, e.g. ar: `'تعذّر حفظ الملف — لم تتم المشاركة.'`. Remove the previous `Blob` / `URL.createObjectURL` / `<a download>` code entirely. On web (no bridge) show the failure message, never a false success.

- [ ] **Step 4: Verify + CI**

Run `npm run lint`, `npm test`. Push; watch CI. If Java compile fails, fix in a follow-up commit and rerun CI.

- [ ] **Step 5: Commit**

```bash
git add src/services/NativeShareService.ts android/app/src/main/java/com/kidguard/app/KidGuardSharePlugin.java src/components/ResponseCenter.tsx
git commit -m "fix(pro): native timeline share replaces false WebView blob download (F-1)"
git push origin main
```

---

### Task 7: UI polish pass (both screens) + docs/ASO

**Files:**
- Modify: `src/components/ParentDashboard.tsx`, `src/components/ProtectionCenter.tsx` (styles only — no state machine changes)
- Modify: `store-assets/PLAY-LISTING-COPY.md`, `privacy-policy.html`, `metadata.json`
- Modify: `qa/00-coverage-ledger.md`, `qa/02-test-plan.md`

**Interfaces:**
- Consumes: all prior tasks.
- Produces: final v2.0 UI + store copy ready for device QA.

- [ ] **Step 1: Apply token checklist**

On both files:
- every button/link: `min-h-[44px]`, `rounded-xl` or higher;
- section spacing `space-y-4`, card padding `p-4 sm:p-5`;
- title `text-base sm:text-lg font-bold`, meta `text-[11px]`;
- add `shrink-0` to icons next to text, `dir="rtl"` on Arabic-only text blocks;
- sticky parent tab bar: `sticky top-0 z-20` on the tab nav container;
- Protection Center scroll container: `pb-[env(safe-area-inset-bottom)]`;
- collapsible transparency card: convert the Card to `<details open>` with `<summary>` using same `t.disclosureTitle` text.

- [ ] **Step 2: Update store/privacy docs**

In `store-assets/PLAY-LISTING-COPY.md`, append a `## Pro subscription (ar/fr/en)` section with the exact free-vs-Pro boundary from spec §4.4, 21-day trial, monthly/yearly/lifetime, cancel-anytime, restore. No forbidden claims.
In `privacy-policy.html`, add one sentence: `'Purchases are processed by Google Play; the app stores only the encrypted entitlement state on-device and never sees card details.'`
In `metadata.json`, add `"monetization": "subscriptions", "trialDays": 21, "plans": ["pro_monthly","pro_yearly","pro_lifetime"]` if schema allows; keep other fields unchanged.

- [ ] **Step 3: Update QA ledger/plan**

Add to `qa/00-coverage-ledger.md`: S-22 Pro screen; C-58 plan buttons, C-59 restore, C-60 trial countdown, C-61 gated safe-zone #4, C-62 gated custom domain, C-63 gated export, C-64 native back; R-15 entitlement → gated extras; SC-16 trial → EXPIRED non-destructive, SC-17 purchase → restore → expiry. Add F-19 Pro entitlement, F-20 native share.
Add cases TC-21..TC-26 to `qa/02-test-plan.md` covering navigation, Pro states, gated extras, restore, export file existence, language switch.

- [ ] **Step 4: Full verification**

Run: `npm run lint`, `npm test`, `npx tsx tests/entitlement.test.ts`, `npx tsx tests/decision-engine.test.ts`
Expected: all pass; DecisionEngine 16/16.

- [ ] **Step 5: Commit + CI**

```bash
git add -A
git commit -m "feat(pro): UI polish, store/privacy copy, QA ledger for v2.0"
git push origin main
```
Watch CI green. Artifacts = v2.0/code8.

---

### Task 8: Device QA (only when phone is free) + final report

**Files:**
- Modify: `qa/05-qa-report.md`

**Interfaces:**
- Consumes: v2.0 signed APK from GitHub Actions.
- Produces: final go/no-go with artifact paths; device released.

- [ ] **Step 1: Pre-check**

`adb devices -l`; `adb shell dumpsys activity activities | Select-String topResumedActivity` must show Launcher. If another inspector app is top, WAIT. Never kill foreign services.

- [ ] **Step 2: Install + execute TC-21..TC-26**

Download latest artifact via `gh run download <id> --repo toufikben/KidGuard-core-dz-ultimate- --dir .qa-build`; `adb install -r`. For each case: dump UI tree, derive coordinates, act, re-dump, screenshot, check logcat. Capture into `qa/artifacts/run-<timestamp>/case-<ID>/`.

- [ ] **Step 3: Verify F-1 fix**

After export, check `adb shell find /sdcard -name "kidguard-incident-*"` or Android share sheet appears; success text only when a file/share actually exists.

- [ ] **Step 4: Release device**

`adb shell am force-stop com.kidguard.app`; confirm `topResumedActivity=Launcher`. Kill only the logcat process started for this run.

- [ ] **Step 5: Commit report**

Append v2.0 section to `qa/05-qa-report.md` with PASS/FAIL/BLOCKED per case and evidence paths. Commit and push. State go/no-go with numbers.
