# KidGuard (v2.2, local-only)

On-device parental-control tool for Android. Adults/parents 18+ only.

## Scope
- No account, no KidGuard backend, no cloud sync, no device-to-device pairing.
- All policy decisions run locally. Safe-zone checks, app/web blocking, schedules, and alerts stay on this device.
- Alerts never send themselves. The parent reviews and taps Send in the system SMS/mail app.
- Visible launcher icon + persistent Android notification. No stealth, no Device Owner, no kiosk, no mic/camera/audio capture.

## Build
Builds are produced by GitHub Actions only (`.github/workflows/build-release.yml`). Local `npm run lint` / `npm test` are analysis only.

## Tests
```
npm run lint
npm test
npx tsx tests/entitlement.test.ts
npx tsx tests/decision-engine.test.ts
```

## Docs
- Store copy: `store-assets/PLAY-LISTING-COPY.md`
- Privacy: `privacy-policy.html`
- Release metadata/data safety: `metadata.json`
- QA plan: `qa/02-test-plan.md`
