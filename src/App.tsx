/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { App as CapApp } from '@capacitor/app';
import {
  DeviceRole,
  LocationPoint,
  SafeZone,
  LoggedAlert,
  ProtectionIncident,
  LastKnownLocation,
  CheckInRequest,
} from './types';
import { Language, translations } from './translations';
import { Navbar } from './components/Navbar';
import { ParentDashboard } from './components/ParentDashboard';
import { ChildView } from './components/ChildView';
import { SettingsModal } from './components/SettingsModal';

import { GeofenceMonitor } from './services/GeofenceMonitor';
import { RiskEngine } from './services/RiskEngine';
import { AlertPolicyManager } from './services/AlertPolicyManager';
import { HealthMonitorService } from './services/HealthMonitorService';
import { AudioService } from './services/AudioService';
import { GpsFreshnessService } from './services/GpsFreshnessService';
import { BackgroundLocationService } from './services/BackgroundLocationService';
import { SmsService } from './services/SmsService';
import { checkPinGate } from './services/SecurityUtils';
import { ProtectionStateService } from './services/ProtectionStateService';
import { ProtectionCenter } from './components/ProtectionCenter';
import { migrateLegacyStorage, secureGet, secureSet } from './services/SecureStore';
import { PolicyStore } from './services/PolicyStore';
import { setCurrentLanguage } from './services/uiLanguage';
import { displayChildName } from './services/childName';
import { isInternetBlockingSchedule } from './services/DecisionEngine';
import { BlockEvent } from './types/protection';
import {
  hasNative,
  KidGuardBilling,
  KidGuardGate,
  KidGuardVpn,
  KidGuardWatch,
} from './services/nativeBridge';
import { Button, inputClass } from './components/ui/primitives';
import { EntitlementService, EntitlementState, BillingSnapshot } from './services/EntitlementService';
import { ProScreen } from './components/ProScreen';
import { Onboarding } from './components/Onboarding';
import { ONBOARDING_KEY, THEME_KEY } from './config';

const SAFE_ZONES_KEY = 'kidguard_safe_zones';
const ROLE_KEY = 'kidguard_role';
const LANG_KEY = 'kidguard_lang';

function loadSafeZones(): SafeZone[] {
  try {
    // Encrypted native store first; fall back to legacy plaintext only during
    // migration so a native build never depends on the WebView store.
    const raw = localStorage.getItem(SAFE_ZONES_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    // Remove legacy demo zones so they can never be used for real tracking.
    const zones = parsed.filter(
      (zone): zone is SafeZone =>
        zone && zone.id !== 'zone_school_1' && zone.id !== 'zone_home_2'
    );
    if (zones.length !== parsed.length) {
      localStorage.setItem(SAFE_ZONES_KEY, JSON.stringify(zones));
    }
    return zones;
  } catch {
    return [];
  }
}

function saveSafeZones(zones: SafeZone[]) {
  void secureSet(SAFE_ZONES_KEY, JSON.stringify(zones));
  // Keep the legacy copy in sync only on web preview; native stores encrypted.
  try {
    if (!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
      .Capacitor?.isNativePlatform?.()) {
      localStorage.setItem(SAFE_ZONES_KEY, JSON.stringify(zones));
      return;
    }
    localStorage.removeItem(SAFE_ZONES_KEY);
  } catch {
    // ignore
  }
}

/** Async load used after migration; rewrites the state with the encrypted copy. */
async function loadSafeZonesSecure(): Promise<SafeZone[] | null> {
  const raw = await secureGet(SAFE_ZONES_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SafeZone[]) : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [role, setRole] = useState<DeviceRole>(() => {
    try {
      return (localStorage.getItem(ROLE_KEY) as DeviceRole) || 'PARENT';
    } catch {
      return 'PARENT';
    }
  });

  const [lang, setLang] = useState<Language>(() => {
    try {
      return (localStorage.getItem(LANG_KEY) as Language) || 'ar';
    } catch {
      return 'ar';
    }
  });

  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('system');
  // Inline ar/fr/en selector for strings that live outside the shared
  // translations table (alerts, prompts, manual SOS reason).
  const tr = (ar: string, fr: string, en: string) =>
    lang === 'fr' ? fr : lang === 'en' ? en : ar;
  // Persist effects stay gated until secure hydration finishes, so launch
  // defaults can never overwrite stored role/lang/theme.
  const [prefsReady, setPrefsReady] = useState(false);

  const [location, setLocation] = useState<LocationPoint>({
    latitude: 36.7538,
    longitude: 3.0588,
    accuracy: 12,
    speed: 0,
    heading: 0,
    altitude: 45,
    timestamp: Date.now(),
    isMockLocation: false,
  });

  const [locationHistory, setLocationHistory] = useState<LocationPoint[]>([]);
  const [safeZones, setSafeZones] = useState<SafeZone[]>(() => loadSafeZones());
  const safeZonesRef = useRef(safeZones);
  safeZonesRef.current = safeZones;
  const [alertHistory, setAlertHistory] = useState<LoggedAlert[]>(() =>
    AlertPolicyManager.getInstance().getAlertHistory()
  );
  const [isSirenActive, setIsSirenActive] = useState(false);
  // Manually triggered sirens (parent toggle / child SOS) must survive the
  // SAFE branch of runEvaluation, which auto-stops sirens on return-to-zone.
  const manualSirenRef = useRef(false);
  const [isSimulatingOutside, setIsSimulatingOutside] = useState(false);
  const [parentActiveTab, setParentActiveTab] = useState<
    'map' | 'zones' | 'alerts' | 'health' | 'settings' | 'protection'
  >('protection');
  const [blockEvents, setBlockEvents] = useState<BlockEvent[]>([]);

  // Gate block attempts are recorded natively as BLOCK_ATTEMPT watch events;
  // surface them in the dashboard. Loaded on mount and on app foreground,
  // since blocks happen while the parent UI is away. (Previously nothing
  // ever populated this state, so the gate-events card was always empty.)
  useEffect(() => {
    const loadBlockEvents = async () => {
      if (!Capacitor.isNativePlatform() || !hasNative('KidGuardWatch')) return;
      try {
        const res = await KidGuardWatch.events();
        const raw = Array.isArray(res?.events) ? res.events : [];
        const mapped = raw
          .filter((e) => String(e.type ?? '') === 'BLOCK_ATTEMPT')
          .map((e) => ({
            id: String(e.id ?? ''),
            packageName: String(e.packageName ?? ''),
            reason: String(e.detail ?? '') as BlockEvent['reason'],
            at: Number(e.at ?? 0),
            synced: false,
          }))
          .filter((e) => e.packageName)
          .slice(0, 50) as BlockEvent[];
        if (mapped.length > 0) setBlockEvents(mapped);
      } catch { /* keep the last known list */ }
    };
    void loadBlockEvents();
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => void } | null = null;
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void loadBlockEvents();
    }).then((h) => { handle = h; });
    return () => { handle?.remove(); };
  }, []);
  const entitlementRef = useRef(EntitlementService.getInstance());
  const billingHandle = useRef<{ remove: () => Promise<void> } | null>(null);
  const [proState, setProState] = useState<EntitlementState | null>(null);
  const [showPro, setShowPro] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [pinRequest, setPinRequest] = useState<{
    scope: string;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [pinDraft, setPinDraft] = useState('');
  const [pinError, setPinError] = useState('');
  const [geoError, setGeoError] = useState<string | null>(null);
  const [locationPermissionReady, setLocationPermissionReady] = useState(!Capacitor.isNativePlatform());
  const [showLocationRationale, setShowLocationRationale] = useState(false);
  const [isBgTracking, setIsBgTracking] = useState(false);
  const protectionState = ProtectionStateService.getInstance();
  const gpsFreshness = GpsFreshnessService.getInstance();
  const [lastKnownLocation, setLastKnownLocation] = useState<LastKnownLocation | null>(() =>
    protectionState.getLastKnownLocation()
  );
  const [activeIncident, setActiveIncident] = useState<ProtectionIncident | null>(() =>
    protectionState.getIncident()
  );
  const [checkIn, setCheckIn] = useState<CheckInRequest | null>(() =>
    protectionState.getIncident()?.checkIn ?? null
  );

  // Expired check-ins must surface as EXPIRED without waiting for a child response.
  useEffect(() => {
    const refresh = () => {
      setCheckIn(protectionState.getIncident()?.checkIn ?? null);
      setActiveIncident(protectionState.getIncident());
    };
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    return () => window.clearInterval(timer);
  }, [protectionState]);

  // PIN gate for settings
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const pinUnlockedAtRef = useRef(0);

  const alertPolicyManager = AlertPolicyManager.getInstance();
  const [alertPolicy, setAlertPolicy] = useState(alertPolicyManager.getConfig());

  const healthMonitor = HealthMonitorService.getInstance();
  const [healthStatus, setHealthStatus] = useState(
    healthMonitor.getHealthDiagnostics(location)
  );

  // One-time migration of legacy plaintext WebView storage into the encrypted store.
  useEffect(() => {
    void (async () => {
      try {
        await migrateLegacyStorage();
      } catch {
        // Secure store unavailable: defaults below still apply.
      }
      await AlertPolicyManager.getInstance().hydrate();
      setAlertPolicy(alertPolicyManager.getConfig());
      setAlertHistory(alertPolicyManager.getAlertHistory());
      let secure: SafeZone[] | null = null;
      try {
        secure = await loadSafeZonesSecure();
      } catch {
        secure = null;
      }
      if (secure) setSafeZones(secure);
      else saveSafeZones(safeZonesRef.current);
      const [storedRole, storedLang, storedTheme] = await Promise.all([
        secureGet(ROLE_KEY).catch(() => null),
        secureGet(LANG_KEY).catch(() => null),
        secureGet(THEME_KEY).catch(() => null),
      ]);
      if (storedRole === 'PARENT' || storedRole === 'CHILD') setRole(storedRole);
      if (storedLang === 'ar' || storedLang === 'en' || storedLang === 'fr') setLang(storedLang);
      if (storedTheme === 'light' || storedTheme === 'dark' || storedTheme === 'system') {
        setTheme(storedTheme);
      }
      setPrefsReady(true);
      setProState(await entitlementRef.current.load());
      const seen = await secureGet(ONBOARDING_KEY).catch(() => null);
      if (seen !== 'done') setShowOnboarding(true);
    })();
  }, []);

  // Billing sync: apply Play-owned purchase state at startup, whenever the
  // app returns to the foreground, and whenever a purchase completes while
  // the Play sheet is up. Without this, a completed purchase only became
  // visible after a manual Restore (or never, on a fresh install).
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !hasNative('KidGuardBilling')) return;
    let alive = true;
    const applySnap = async (snap: BillingSnapshot) => {
      const current = await entitlementRef.current.load();
      if (alive) setProState(entitlementRef.current.applyBilling(current, snap));
    };
    const sync = async () => {
      try {
        const snap = (await KidGuardBilling.getEntitlement()) as unknown as BillingSnapshot;
        await applySnap(snap);
      } catch {
        /* billing unavailable: keep local state */
      }
    };
    void sync();
    const stateHandle = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void sync();
    });
    KidGuardBilling.addListener('purchaseUpdated', (snap) => {
      void applySnap(snap as unknown as BillingSnapshot);
    }).then((h) => {
      if (!alive) void h.remove().catch(() => undefined);
      else billingHandle.current = h;
    }).catch(() => undefined);
    return () => {
      alive = false;
      void stateHandle.then((h) => h.remove()).catch(() => undefined);
      const h = billingHandle.current;
      if (h) void h.remove().catch(() => undefined);
    };
  }, []);

  // Persist role, language & theme to the encrypted store (no plaintext copy
  // on native), gated until hydration completes.
  useEffect(() => {
    if (!prefsReady) return;
    void secureSet(ROLE_KEY, role).catch(() => undefined);
  }, [role, prefsReady]);

  useEffect(() => {
    if (!prefsReady) return;
    void secureSet(LANG_KEY, lang).catch(() => undefined);
  }, [lang, prefsReady]);

  useEffect(() => {
    if (!prefsReady) return;
    void secureSet(THEME_KEY, theme).catch(() => undefined);
  }, [theme, prefsReady]);

  // Service-layer text (SMS/email bodies, native alerts) is built outside
  // React, so it needs the live language pushed to it synchronously.
  useEffect(() => {
    setCurrentLanguage(lang);
  }, [lang]);

  const systemDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const darkActive = theme === 'dark' || (theme === 'system' && systemDark);

  const evaluatingRef = useRef(false);

  const runEvaluation = useCallback(
    async (currentLoc: LocationPoint, zones: SafeZone[]) => {
      // Serialize evaluations: alert dispatch awaits SMS/email, and two GPS
      // fixes arriving before that await must not both send an alert.
      if (evaluatingRef.current) return;
      evaluatingRef.current = true;
      try {
      // Freshness is enforced exactly ONCE, at ingestion (handleLocation).
      // Gating again here rejected every real fix: accept() records the
      // timestamp, so the same fix re-checked in the same tick returns
      // OUT_OF_ORDER and nothing — geofence, risk, incidents, alerts — ever
      // updated from live GPS. Re-evaluating an already-accepted fix (ping,
      // zone save, simulation) is legitimate, so this call trusts its caller.
      const currentPolicy = alertPolicyManager.getConfig();
      const geofenceMonitor = GeofenceMonitor.getInstance();
      const geofenceEval = geofenceMonitor.evaluate(
        currentLoc,
        zones,
        currentPolicy.instant1mExitEmergency ?? false,
        currentPolicy.exitConfirmationsRequired,
        currentPolicy.exitConfirmationDelayMinutes,
        lang
      );

      const riskEngine = RiskEngine.getInstance();
      const assessment = riskEngine.assessRisk(
        currentLoc,
        geofenceEval,
        healthStatus.batteryLevel,
        healthStatus.tamperDetected,
        currentLoc.isMockLocation || false,
        lang,
        currentPolicy.instant1mExitEmergency ?? false
      );

      const loggedAlert = await alertPolicyManager.evaluateAndDispatch(
        assessment,
        currentLoc
      );

      if (loggedAlert) {
        setAlertHistory((prev) => [loggedAlert, ...prev]);
      }

      const shouldOpenIncident =
        assessment.state === 'OUTSIDE_ZONE' ||
        assessment.state === 'DANGER' ||
        assessment.state === 'EMERGENCY';
      if (shouldOpenIncident) {
        const incident = protectionState.startIncident(
          'local-device',
          assessment.riskFactors[0] || assessment.state,
          protectionState.recordLocation(currentLoc, 'LIVE_GPS')
        );
        setActiveIncident(incident);
        setLastKnownLocation(protectionState.getLastKnownLocation());
      } else if (assessment.state === 'SAFE' || assessment.state === 'RETURNED_TO_SAFE_ZONE') {
        protectionState.resolveIncident();
        setActiveIncident(protectionState.getIncident());
        // Only auto-stop sirens the geofence itself started. A manual siren
        // (parent toggle or child SOS) stays until someone stops it via its
        // banner/toggle — otherwise SOS fired-and-vanished within a tick.
        if (!manualSirenRef.current) {
          if (AudioService.getInstance().isSirenRunning()) {
            AudioService.getInstance().stopEmergencySiren();
          }
          setIsSirenActive(false);
        }
      }

      if (
        currentPolicy.triggerEmergencyOnExit &&
        (assessment.state === 'OUTSIDE_ZONE' ||
          assessment.state === 'DANGER' ||
          assessment.state === 'EMERGENCY')
      ) {
        if (!AudioService.getInstance().isSirenRunning()) {
          AudioService.getInstance().startEmergencySiren();
          setIsSirenActive(true);
        }
      }

      setHealthStatus(healthMonitor.getHealthDiagnostics(currentLoc));
      setRiskAssessment(assessment);
      setLastKnownLocation(protectionState.getLastKnownLocation());
      return assessment;
      } finally {
        evaluatingRef.current = false;
      }
    },
    [
      healthStatus.batteryLevel,
      healthStatus.tamperDetected,
      lang,
      protectionState,
    ]
  );

  const runEvaluationRef = useRef(runEvaluation);
  runEvaluationRef.current = runEvaluation;

  const [riskAssessment, setRiskAssessment] = useState(() =>
    RiskEngine.getInstance().assessRisk(
      location,
      GeofenceMonitor.getInstance().evaluate(location, safeZones, false, undefined, undefined, lang),
      100,
      false,
      false,
      lang
    )
  );

  // Explain location use before the native runtime permission prompt.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    Geolocation.checkPermissions()
      .then((status) => {
        const granted = status.location === 'granted' || status.coarseLocation === 'granted';
        setLocationPermissionReady(granted);
        healthMonitor.setPermissionStatus('location', granted);
        setShowLocationRationale(!granted);
      })
      .catch((error) => {
        console.warn('[Location] permission check failed', error);
        setShowLocationRationale(true);
      });
  }, []);

  const handleLocationPermissionRequest = async () => {
    try {
      const status = await Geolocation.requestPermissions({
        permissions: ['location', 'coarseLocation'],
      });
      const granted = status.location === 'granted' || status.coarseLocation === 'granted';
      setLocationPermissionReady(granted);
      healthMonitor.setPermissionStatus('location', granted);
      setShowLocationRationale(!granted);
      if (!granted) {
        setGeoError(
          lang === 'ar'
            ? 'لم يتم منح صلاحية الموقع. لا يمكن تشغيل التتبع حتى تسمح بها من إعدادات Android.'
            : lang === 'fr'
            ? "Autorisation de localisation non accordée. Activez-la dans les paramètres Android pour démarrer le suivi."
            : 'Location permission was not granted. Enable it in Android settings to start tracking.'
        );
      }
    } catch (error) {
      console.warn('[Location] permission request failed', error);
      setShowLocationRationale(true);
    }
  };

  // Hybrid GPS: Background service on native (Android/iOS via Capacitor), HTML5 on web
  useEffect(() => {
    const bgService = BackgroundLocationService.getInstance();
    let unsub: (() => void) | null = null;
    let webWatchId: number | null = null;

    const handleLocation = (realLoc: LocationPoint) => {
      setGeoError(null);
      const freshness = gpsFreshness.accept(realLoc);
      if (freshness.accepted === false) {
        console.warn('[GPS] discarded fix before state mutation', freshness.reason);
        return;
      }
      if (!isSimulatingOutside) {
        protectionState.recordLocation(realLoc, Capacitor.isNativePlatform() ? 'BACKGROUND_GPS' : 'LIVE_GPS');
        setLastKnownLocation(protectionState.getLastKnownLocation());
        setLocation(realLoc);
        setLocationHistory((hist) => [...hist.slice(-30), realLoc]);
        runEvaluationRef.current(realLoc, safeZonesRef.current);
      }
    };

    const startTracking = async () => {
      if (Capacitor.isNativePlatform() && !locationPermissionReady) {
        return;
      }
      if (Capacitor.isNativePlatform()) {
        // Native background GPS
        unsub = bgService.onLocation(handleLocation);
        const ok = await bgService.start();
        setIsBgTracking(ok && bgService.isTracking());
        if (!ok) {
          setGeoError(
            lang === 'ar'
              ? 'تعذر تشغيل التتبع في الخلفية. تحقق من أذونات الموقع.'
              : lang === 'fr'
              ? "Impossible de démarrer le suivi en arrière-plan. Vérifiez les autorisations."
              : 'Could not start background tracking. Check location permissions.'
          );
        }
      } else {
        // Web / browser fallback
        if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
          setGeoError(
            lang === 'ar'
              ? 'جهازك لا يدعم خدمة تحديد الموقع'
              : lang === 'fr'
              ? "La géolocalisation n'est pas prise en charge"
              : 'Geolocation is not supported on this device'
          );
          return;
        }
        webWatchId = navigator.geolocation.watchPosition(
          (pos) => {
            handleLocation({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: pos.coords.accuracy || 10,
              speed: pos.coords.speed ?? 0,
              heading: pos.coords.heading ?? 0,
              altitude: pos.coords.altitude ?? 0,
              timestamp: pos.timestamp || Date.now(),
              isMockLocation: false,
            });
          },
          (err) => {
            const msg =
              err.code === 1
                ? lang === 'ar'
                  ? 'تم رفض إذن الموقع. يرجى تفعيله من إعدادات المتصفح.'
                  : lang === 'fr'
                  ? "Autorisation de localisation refusée. Veuillez l'activer dans les paramètres."
                  : 'Location permission denied. Please enable it in browser settings.'
                : err.code === 2
                ? lang === 'ar'
                  ? 'تعذر الحصول على الموقع. تحقق من تفعيل GPS.'
                  : lang === 'fr'
                  ? "Position indisponible. Vérifiez que le GPS est activé."
                  : 'Position unavailable. Check that GPS is enabled.'
                : lang === 'ar'
                ? 'انتهت مهلة تحديد الموقع. حاول مرة أخرى.'
                : lang === 'fr'
                ? "Délai de localisation dépassé. Réessayez."
                : 'Location request timed out.';
            setGeoError(msg);
            console.warn('GPS error:', err.message);
          },
          {
            enableHighAccuracy: true,
            maximumAge: 2000,
            timeout: 15000,
          }
        );
      }
    };

    startTracking();

    // Re-start background tracking when the app returns from background (native only)
    let appStateHandle: { remove: () => void } | null = null;
    if (Capacitor.isNativePlatform()) {
      CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive && !bgService.isTracking()) {
          bgService.start().then((ok) => setIsBgTracking(ok && bgService.isTracking()));
        }
      }).then((h) => {
        appStateHandle = h;
      });
    }

    return () => {
      if (unsub) unsub();
      if (Capacitor.isNativePlatform()) {
        bgService.stop();
      }
      if (webWatchId != null) {
        navigator.geolocation.clearWatch(webWatchId);
      }
      appStateHandle?.remove();
    };
  }, [isSimulatingOutside, lang, locationPermissionReady]);

  // R6: a BLOCK_INTERNET_ONLY schedule drives the local VPN. The VPN is still
  // started only with the parent's explicit Android consent — this effect just
  // requests/stops the tunnel, never bypasses that consent.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (!hasNative('KidGuardVpn')) return;
    const bridge = KidGuardVpn;
    if (!bridge) return;
    let disposed = false;
    let appStateHandleRef: { remove: () => void } | null = null;

    const sync = async () => {
      if (disposed) return;
      const policy = await PolicyStore.getInstance().load();
      const desired = policy.webFilter.enabled || isInternetBlockingSchedule(policy, new Date());
      // Ask the native tunnel for its real state instead of remembering what
      // this JS layer last sent. The user can stop protection from the
      // notification (native stops the service), and reopening the app is the
      // documented resume — a cached `wasBlocking` flag made that resume a
      // silent no-op, so web filtering stayed off until a full restart.
      let actual = false;
      try {
        actual = (await bridge.isEnabled()).enabled === true;
      } catch {
        // Bridge unavailable: fall back to the desired state rather than
        // issuing a blind start.
        return;
      }
      if (desired === actual) return;
      try {
        await (desired ? bridge.start() : bridge.stop());
      } catch (error) {
        console.warn('[VPN] schedule sync failed', error);
      }
    };

    void sync();
    const timer = window.setInterval(() => void sync(), 60_000);
    const onActive = () => void sync();
    CapApp.addListener('appStateChange', onActive).then((h) => {
      if (!disposed) appStateHandleRef = h;
      else h.remove();
    });
    return () => {
      disposed = true;
      window.clearInterval(timer);
      appStateHandleRef?.remove();
    };
  }, []);

  // Android hardware back: unwind in-app surfaces before exiting. Without this
  // the WebView finishes the activity immediately and the launcher/other apps
  // appear, which users experience as "the app closed by itself".
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => void } | null = null;
    let disposed = false;
    CapApp.addListener('backButton', () => {
      if (pinRequest) {
        cancelPinRequest();
      } else if (showPro) {
        setShowPro(false);
      } else if (isSettingsModalOpen) {
        setIsSettingsModalOpen(false);
      } else if (showLocationRationale) {
        setShowLocationRationale(false);
      } else if (role === 'PARENT' && parentActiveTab !== 'protection') {
        setParentActiveTab('protection');
      } else {
        void CapApp.exitApp();
      }
    }).then((h) => {
      if (disposed) void h.remove();
      else handle = h;
    }).catch(() => undefined);
    return () => {
      disposed = true;
      handle?.remove();
    };
  }, [pinRequest, showPro, isSettingsModalOpen, showLocationRationale, role, parentActiveTab]);

  useEffect(() => {
    const checkDeviceHealth = async () => {
      await healthMonitor.refreshNativeState();
      const diagnostics = healthMonitor.getHealthDiagnostics(location);
      setHealthStatus(diagnostics);
      if (
        diagnostics.batteryKnown &&
        diagnostics.batteryLevel >= 0 &&
        diagnostics.batteryLevel <= (alertPolicy.batteryAlertThreshold ?? 15)
      ) {
        void alertPolicyManager.sendBatteryAlert(location, diagnostics.batteryLevel);
      }
    };
    checkDeviceHealth();
    const healthTimer = window.setInterval(checkDeviceHealth, 60_000);
    return () => window.clearInterval(healthTimer);
  }, [location, alertPolicy.batteryAlertThreshold, alertPolicy.batterySmsEnabled, alertPolicy.smsMode]);

  const handleSaveSafeZone = (zoneData: Omit<SafeZone, 'id' | 'createdAt'>) => {
    // Defense in depth: a zone with non-finite or out-of-range coordinates
    // would make every distance Infinity and pin the child "outside" forever.
    const lat = Number(zoneData.latitude);
    const lng = Number(zoneData.longitude);
    const radius = Number(zoneData.radius);
    const coordOk =
      Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
      Number.isFinite(lng) && lng >= -180 && lng <= 180;
    const radiusOk = Number.isFinite(radius) && radius >= 50 && radius <= 100000;
    if (!coordOk || !radiusOk || !zoneData.name.trim()) {
      window.alert(
        lang === 'ar'
          ? 'بيانات الموقع غير صالحة. حدّد النقطة من الخريطة أو استخدم موقعك الحالي.'
          : lang === 'fr'
          ? 'Coordonnées invalides. Sélectionnez un point sur la carte ou utilisez votre position.'
          : 'Invalid location data. Pick a point on the map or use your current location.'
      );
      return;
    }
    // Pro cap enforced at the save boundary too - the map-click path opens
    // the form directly and must not bypass the ParentDashboard gate.
    const isProNow = proState ? entitlementRef.current.isPro(proState) : false;
    if (safeZones.length >= 3 && !isProNow) {
      setShowPro(true);
      return;
    }
    const newZone: SafeZone = {
      ...zoneData,
      id: `zone_${Date.now()}`,
      createdAt: Date.now(),
    };
    const updated = [...safeZones, newZone];
    setSafeZones(updated);
    saveSafeZones(updated);
    runEvaluation(location, updated);
  };

  const handleDeleteSafeZone = (zoneId: string) => {
    const confirmMsg =
      lang === 'ar'
        ? 'هل أنت متأكد من حذف هذه المنطقة الآمنة؟'
        : lang === 'fr'
        ? 'Êtes-vous sûr de vouloir supprimer cette zone sûre ?'
        : 'Are you sure you want to delete this safe zone?';
    if (!window.confirm(confirmMsg)) return;

    const updated = safeZones.filter((z) => z.id !== zoneId);
    setSafeZones(updated);
    saveSafeZones(updated);
    runEvaluation(location, updated);
  };

  const handleUpdateAlertPolicy = (newConfig: Partial<typeof alertPolicy>) => {
    alertPolicyManager.updateConfig(newConfig);
    setAlertPolicy(alertPolicyManager.getConfig());
  };

  const handleToggleSiren = () => {
    const audioService = AudioService.getInstance();
    if (isSirenActive) {
      manualSirenRef.current = false;
      audioService.stopEmergencySiren();
      setIsSirenActive(false);
    } else {
      manualSirenRef.current = true;
      audioService.startEmergencySiren();
      setIsSirenActive(true);
    }
  };

  const handleSyncNow = async () => {
    // Local-only refresh. No network, no remote queue.
    await healthMonitor.refreshNativeState();
    setHealthStatus(healthMonitor.getHealthDiagnostics(location));
  };

  const handleRequestCheckIn = () => {
    const request = protectionState.requestCheckIn('local-device');
    setCheckIn(request);
    setActiveIncident(protectionState.getIncident());
  };

  const handleStartIncident = () => {
    const incident = protectionState.startIncident(
      'local-device',
      'Manually opened on this device',
      protectionState.getLastKnownLocation() ?? undefined
    );
    setActiveIncident(incident);
  };

  const handleResolveIncident = () => {
    const incident = protectionState.resolveIncident();
    setActiveIncident(incident);
    setCheckIn(protectionState.getIncident()?.checkIn ?? null);
  };

  const handleRespondCheckIn = () => {
    const response = protectionState.respondToCheckIn('CONFIRMED');
    setCheckIn(response);
    setActiveIncident(protectionState.getIncident());
  };

  const handleTriggerSos = () => {
    manualSirenRef.current = true;
    AudioService.getInstance().startEmergencySiren();
    setIsSirenActive(true);
    const sosLoc: LocationPoint = { ...location, timestamp: Date.now() };
    // Forced SOS path: a child pressing SOS inside a safe zone must still
    // alert the parent immediately. Bypass geofence assessment entirely —
    // runEvaluation() would assess SAFE, resolve the incident, and dispatch
    // nothing.
    const incident = protectionState.startIncident(
      'local-device',
      'SOS',
      protectionState.recordLocation(sosLoc, 'LIVE_GPS'),
    );
    setActiveIncident(incident);
    setLastKnownLocation(protectionState.getLastKnownLocation());
    void alertPolicyManager
      .evaluateAndDispatch(
        {
          state: 'EMERGENCY',
          riskLevel: 'CRITICAL',
          riskScore: 100,
          confidence: 100,
          riskFactors: ['SOS'],
          timestamp: Date.now(),
        },
        sosLoc,
        { force: true },
      )
      .then((logged) => {
        if (logged) setAlertHistory((prev) => [logged, ...prev]);
      })
      .catch(() => undefined);
  };

  const handleSendManualSms = async () => {
    const phone = alertPolicy.parentPhone.trim();
    if (!phone) {
      window.alert(
        tr(
          'أضف رقم الوالد أولاً من الإعدادات.',
          'Ajoutez d’abord le numéro du parent dans les paramètres.',
          'Add the parent phone number first in Settings.'
        )
      );
      return;
    }
    const result = await SmsService.getInstance().sendAlertSms(
      phone,
      displayChildName(alertPolicy.childName, lang),
      tr(
        'تنبيه يدوي من الطفل',
        'Alerte manuelle de l’enfant',
        'Manual alert from the child'
      ),
      { ...location, timestamp: Date.now() },
      'CONFIRM'
    );
    if (!result.success) {
      window.alert(
        result.error ||
          tr('تعذر فتح تطبيق الرسائل.', 'Impossible d’ouvrir l’application SMS.', 'Could not open the SMS app.')
      );
    }
  };

  const PIN_IDLE_MS = 60_000;
  const askParentPin = async (scope: string): Promise<boolean> => {
    // One successful PIN grants a short, scoped grace period — not a permanent
    // session-wide bypass on a device shared with a child.
    const fresh = pinUnlocked && Date.now() - pinUnlockedAtRef.current < PIN_IDLE_MS;
    const hash = alertPolicyManager.getConfig().parentPinHash;
    if (!hash || fresh) return true;
    setPinDraft('');
    setPinError('');
    // Never orphan a previous caller: resolve it denied before replacing.
    if (pinRequest) pinRequest.resolve(false);
    return new Promise<boolean>((resolve) => {
      setPinRequest({ scope, resolve });
    });
  };

  const submitPinRequest = async () => {
    if (!pinRequest) return;
    let res: Awaited<ReturnType<typeof checkPinGate>>;
    try {
      res = await checkPinGate(pinRequest.scope, pinDraft, alertPolicyManager.getConfig().parentPinHash ?? '');
    } catch {
      setPinError(
        lang === 'ar'
          ? 'تعذر التحقق من الرمز. حاول مجدداً.'
          : lang === 'fr'
          ? 'Vérification impossible. Réessayez.'
          : 'Could not verify PIN. Try again.',
      );
      return;
    }
    if (res.ok === false) {
      setPinError(
        res.retryAfterMs > 0
          ? lang === 'ar'
            ? `محاولات كثيرة. حاول بعد ${Math.ceil(res.retryAfterMs / 1000)} ثانية.`
            : `Too many attempts. Try again in ${Math.ceil(res.retryAfterMs / 1000)}s.`
          : lang === 'ar'
          ? 'رمز PIN غير صحيح'
          : lang === 'fr'
          ? 'Code PIN incorrect'
          : 'Incorrect PIN'
      );
      return;
    }
    if (res.needsUpgrade) handleUpdateAlertPolicy({ parentPinHash: res.needsUpgrade });
    setPinUnlocked(true);
    pinUnlockedAtRef.current = Date.now();
    setPinRequest(null);
    setPinDraft('');
    pinRequest.resolve(true);
  };

  const cancelPinRequest = () => {
    if (!pinRequest) return;
    pinRequest.resolve(false);
    setPinRequest(null);
    setPinDraft('');
    setPinError('');
  };

  const handleRoleChange = async (nextRole: DeviceRole) => {
    if (nextRole === role) return;
    if (nextRole === 'PARENT' && !(await askParentPin('role-switch'))) return;
    setRole(nextRole);
  };

  // PIN-protected open settings
  const handleOpenSettings = async () => {
    if (!(await askParentPin('settings'))) return;
    setIsSettingsModalOpen(true);
  };

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className={`min-h-[100dvh] font-sans bg-slate-950 text-slate-100 transition-colors ${
        darkActive ? 'dark' : 'light-mode-override'
      }`}
    >
      {showLocationRationale && !showOnboarding && Capacitor.isNativePlatform() && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm">
          <div className={`w-full max-w-md rounded-2xl border border-emerald-500/30 bg-slate-900 p-5 shadow-2xl ${lang === 'ar' ? 'text-right' : 'text-left'}`} role="dialog" aria-modal="true" aria-labelledby="location-rationale-title">
            <h2 id="location-rationale-title" className="text-lg font-bold text-emerald-300">{translations[lang].locationRationaleTitle}</h2>
            <p className="mt-3 text-sm leading-6 text-slate-200">{translations[lang].locationRationaleBody}</p>
            <p className="mt-2 text-xs leading-5 text-slate-400">{translations[lang].locationRationaleNote}</p>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setShowLocationRationale(false)} className="min-h-[44px] flex-1 rounded-xl border border-slate-700 px-3 text-sm text-slate-300">{translations[lang].locationRationaleLater}</button>
              <button type="button" onClick={handleLocationPermissionRequest} className="min-h-[44px] flex-1 rounded-xl bg-emerald-600 px-3 text-sm font-bold text-white">{translations[lang].locationRationaleContinue}</button>
            </div>
          </div>
        </div>
      )}
      <Navbar
        role={role}
        setRole={handleRoleChange}
        lang={lang}
        setLang={setLang}
        theme={theme}
        setTheme={setTheme}
        isOnline={healthStatus.networkConnected}
        onOpenSettings={handleOpenSettings}
      />

      {pinRequest && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'ar' ? 'رمز PIN الخاص بالوالد' : 'Parent PIN'}
          onKeyDown={(e) => {
            if (e.key !== 'Tab') return;
            const focusables = Array.from(
              (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])'),
            );
            if (focusables.length === 0) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first.focus();
            }
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-slate-50">
              {lang === 'ar' ? 'رمز PIN الخاص بالوالد' : lang === 'fr' ? 'Code PIN parent' : 'Parent PIN'}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {lang === 'ar'
                ? 'مطلوب للمتابعة إلى إعدادات الوالد.'
                : lang === 'fr'
                ? 'Requis pour accéder aux réglages parentaux.'
                : 'Required to continue to parent settings.'}
            </p>
            <input
              autoFocus
              type="password"
              inputMode="numeric"
              maxLength={12}
              value={pinDraft}
              onChange={(e) => { setPinDraft(e.target.value.slice(0, 12)); setPinError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') void submitPinRequest(); }}
              aria-label={lang === 'ar' ? 'رمز PIN' : 'PIN'}
              className={`${inputClass} mt-4 text-center text-lg tracking-[0.4em] dark:bg-slate-800 dark:text-slate-100`}
            />
            {pinError && (
              <p role="alert" className="mt-2 text-xs font-semibold text-red-400">{pinError}</p>
            )}
            <div className="mt-5 flex gap-2">
              <Button variant="ghost" onClick={cancelPinRequest} className="flex-1">
                {lang === 'ar' ? 'إلغاء' : lang === 'fr' ? 'Annuler' : 'Cancel'}
              </Button>
              <Button onClick={() => void submitPinRequest()} disabled={pinDraft.length < 4} className="flex-1">
                {lang === 'ar' ? 'تحقق' : lang === 'fr' ? 'Vérifier' : 'Verify'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {isSettingsModalOpen && (
        <SettingsModal
          isOpen
          onClose={() => setIsSettingsModalOpen(false)}
          lang={lang}
          setLang={setLang}
          theme={theme}
          setTheme={setTheme}
          alertPolicy={alertPolicy}
          onUpdateAlertPolicy={handleUpdateAlertPolicy}
          healthStatus={healthStatus}
          role={role}
          onReplayOnboarding={() => setShowOnboarding(true)}
        />
      )}

      <main className="pb-0 sm:pb-6">
        {/* GPS permission / error banner */}
        {geoError && (
          <div className="bg-amber-900/90 border-b border-amber-700 py-2 px-4 text-center text-xs text-amber-100">
            ⚠️ {geoError}
          </div>
        )}

        {/* Native background tracking status */}
        {Capacitor.isNativePlatform() && (
          <div className="bg-slate-900/70 border-b border-slate-800 py-1 px-4 text-center text-[10px] text-emerald-400">
            {isBgTracking
              ? (lang === 'ar' ? '📍 خدمة الموقع المحلية نشطة' : lang === 'fr' ? '📍 Service de localisation local actif' : '📍 Local location service active')
              : (lang === 'ar' ? '📍 خدمة الموقع المحلية متوقفة' : lang === 'fr' ? '📍 Service de localisation local arrêté' : '📍 Local location service stopped')}
          </div>
        )}

        {/* Simulation banner — dev only; never ship a location-faking toggle */}
        {import.meta.env.DEV && (
        <div className="bg-slate-900/90 border-b border-slate-800 py-2 px-4 text-center text-xs text-slate-400 flex items-center justify-center gap-4 flex-wrap">
          <span className="font-semibold text-slate-300">
            اختبار ومحاكاة الخروج من المنطقة الآمنة:
          </span>
          <button
            onClick={() => {
              const next = !isSimulatingOutside;
              const szLat = safeZones[0]?.latitude;
              const szLng = safeZones[0]?.longitude;
              const baseLat =
                typeof szLat === 'number' && Number.isFinite(szLat) ? szLat : 36.7538;
              const baseLng =
                typeof szLng === 'number' && Number.isFinite(szLng) ? szLng : 3.0588;

              setIsSimulatingOutside(next);
              GeofenceMonitor.getInstance().resetState();
              RiskEngine.getInstance().resetEngine();

              const simulatedLoc = {
                ...location,
                latitude: next ? baseLat + 0.025 : baseLat,
                longitude: next ? baseLng + 0.025 : baseLng,
                speed: next ? 4 : 0,
                timestamp: Date.now(),
              };
              setLocation(simulatedLoc);
              runEvaluation(simulatedLoc, safeZones);
            }}
            className={`px-3 py-1 rounded-full text-xs font-bold transition-all border ${
              isSimulatingOutside
                ? 'bg-red-500/20 text-red-300 border-red-500/40 shadow-sm'
                : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
            }`}
          >
            {isSimulatingOutside
              ? 'إيقاف المحاكاة وإعادة الطفل للمنطقة'
              : 'محاكاة: الطفل داخل المنطقة الآمنة'}
          </button>
        </div>
        )}

        {role === 'PARENT' ? (
          <ParentDashboard
            location={location}
            riskAssessment={riskAssessment}
            safeZones={safeZones}
            alertHistory={alertHistory}
            healthStatus={healthStatus}
            alertPolicy={alertPolicy}
            locationHistory={locationHistory}
            lang={lang}
            onSaveSafeZone={handleSaveSafeZone}
            onDeleteSafeZone={handleDeleteSafeZone}
            onUpdateAlertPolicy={handleUpdateAlertPolicy}
            onSyncNow={handleSyncNow}
            onTriggerSiren={handleToggleSiren}
            isSirenActive={isSirenActive}
            onPingLocation={() => runEvaluation(location, safeZones)}
            onOpenSettings={handleOpenSettings}
            activeTab={parentActiveTab}
            onTabChange={setParentActiveTab}
            protectionSlot={
              parentActiveTab === 'protection' ? (
                <ProtectionCenter
                  lang={lang}
                  pinHash={alertPolicy.parentPinHash}
                  onPinChange={(hash) => handleUpdateAlertPolicy({ parentPinHash: hash })}
                  onVpnToggle={async (enabled) => {
                    if (!Capacitor.isNativePlatform() || !hasNative('KidGuardVpn')) return false;
                    try {
                      if (enabled) {
                        await KidGuardVpn.start();
                        // The tunnel establishes asynchronously after start();
                        // poll briefly instead of instantly reverting the toggle.
                        for (let i = 0; i < 6; i++) {
                          const s = await KidGuardVpn.isEnabled();
                          if (s.enabled === true) return true;
                          await new Promise((r) => setTimeout(r, 500));
                        }
                        return false;
                      }
                      await KidGuardVpn.stop();
                      // stopService is asynchronous too: report the real end
                      // state instead of a blind success.
                      for (let i = 0; i < 6; i++) {
                        const s = await KidGuardVpn.isEnabled();
                        if (s.enabled === false) return true;
                        await new Promise((r) => setTimeout(r, 500));
                      }
                      return false;
                    } catch (error) {
                      console.warn('[VPN] toggle failed', error);
                      return false;
                    }
                  }}
                  onAccessibilityCheck={async () => {
                    if (!Capacitor.isNativePlatform() || !hasNative('KidGuardGate')) return null;
                    try {
                      const res = await KidGuardGate.isEnabled();
                      return res.enabled;
                    } catch {
                      return false;
                    }
                  }}
                  blockEvents={blockEvents}
                />
              ) : null
            }
            isPro={proState ? entitlementRef.current.isPro(proState) : false}
            onUpgrade={() => setShowPro(true)}
            activeIncident={activeIncident}
            lastKnownLocation={lastKnownLocation}
            checkIn={checkIn}
            onRequestCheckIn={handleRequestCheckIn}
            onStartIncident={handleStartIncident}
            onResolveIncident={handleResolveIncident}
          />
        ) : (
          <ChildView
            location={location}
            riskAssessment={riskAssessment}
            safeZones={safeZones}
            healthStatus={healthStatus}
            childName={displayChildName(alertPolicy.childName, lang)}
            lang={lang}
            onTriggerSos={handleTriggerSos}
            onSendManualSms={handleSendManualSms}
            onTriggerSiren={handleToggleSiren}
            isSirenActive={isSirenActive}
            checkIn={checkIn}
            onRespondCheckIn={handleRespondCheckIn}
          />
        )}
      </main>

      {showOnboarding && (
        <Onboarding
          lang={lang}
          onDone={() => {
            void secureSet(ONBOARDING_KEY, 'done');
            setShowOnboarding(false);
          }}
        />
      )}

      {showPro && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 backdrop-blur-sm">
          <div className="min-h-full bg-white dark:bg-slate-950">
            <ProScreen
              lang={lang}
              state={proState}
              onBack={() => setShowPro(false)}
              onPurchase={async (planId) => {
                if (!hasNative('KidGuardBilling')) return;
                try {
                  const result = await KidGuardBilling.purchase({ planId });
                  if (result?.ok) {
                    // purchase() resolves at flow launch, not completion. The
                    // purchaseUpdated listener applies the snapshot when Play
                    // finishes; poll restore briefly as a safety net.
                    for (let i = 0; i < 5; i++) {
                      await new Promise((r) => setTimeout(r, 2500));
                      const snap = (await KidGuardBilling.restore()) as unknown as BillingSnapshot;
                      const current = await entitlementRef.current.load();
                      const next = entitlementRef.current.applyBilling(current, snap);
                      setProState(next);
                      if (snap.ownedSkus?.length) break;
                    }
                  }
                } catch (error) {
                  console.warn('[Billing] purchase failed', error);
                }
              }}
              onRestore={async () => {
                if (!hasNative('KidGuardBilling')) return;
                try {
                  const snap = (await KidGuardBilling.restore()) as unknown as BillingSnapshot;
                  const current = proState ?? (await entitlementRef.current.load());
                  setProState(entitlementRef.current.applyBilling(current, snap));
                } catch (error) {
                  console.warn('[Billing] restore failed', error);
                }
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}