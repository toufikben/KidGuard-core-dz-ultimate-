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
import { Language } from './translations';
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
import { PairingService } from './services/PairingService';
import { OfflineQueueService } from './services/OfflineQueueService';
import { BackgroundLocationService } from './services/BackgroundLocationService';
import { SmsService } from './services/SmsService';
import { checkPinGate } from './services/SecurityUtils';
import { ProtectionStateService } from './services/ProtectionStateService';
import { ProtectionCenter } from './components/ProtectionCenter';
import { migrateLegacyStorage, secureGet, secureSet } from './services/SecureStore';
import { PolicyStore } from './services/PolicyStore';
import { isInternetBlockingSchedule } from './services/DecisionEngine';
import { BlockEvent } from './types/protection';
import { Button, inputClass } from './components/ui/primitives';
import { EntitlementService, EntitlementState, BillingSnapshot } from './services/EntitlementService';
import { ProScreen } from './components/ProScreen';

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

  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('dark');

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
  const [isSimulatingOutside, setIsSimulatingOutside] = useState(false);
  const [parentActiveTab, setParentActiveTab] = useState<
    'map' | 'zones' | 'alerts' | 'health' | 'settings' | 'pairing' | 'protection'
  >('map');
  const [blockEvents, setBlockEvents] = useState<BlockEvent[]>([]);
  const entitlementRef = useRef(EntitlementService.getInstance());
  const [proState, setProState] = useState<EntitlementState | null>(null);
  const [showPro, setShowPro] = useState(false);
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
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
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

  const pairingService = PairingService.getInstance();
  const [pairingInfo, setPairingInfo] = useState(pairingService.getPairingInfo());

  const healthMonitor = HealthMonitorService.getInstance();
  const [healthStatus, setHealthStatus] = useState(
    healthMonitor.getHealthDiagnostics(location)
  );

  // One-time migration of legacy plaintext WebView storage into the encrypted store.
  useEffect(() => {
    void (async () => {
      await migrateLegacyStorage();
      await AlertPolicyManager.getInstance().hydrate();
      const secure = await loadSafeZonesSecure();
      if (secure) setSafeZones(secure);
      else saveSafeZones(safeZonesRef.current);
      setProState(await entitlementRef.current.load());
    })();
  }, []);

  // Persist role & language to the encrypted store (no plaintext copy on native).
  useEffect(() => {
    void secureSet(ROLE_KEY, role);
  }, [role]);

  useEffect(() => {
    void secureSet(LANG_KEY, lang);
  }, [lang]);

  // Refresh offline queue count
  const refreshOfflineCount = useCallback(() => {
    const count = OfflineQueueService.getInstance().getPendingEvents().length;
    setPendingOfflineCount(count);
  }, []);

  useEffect(() => {
    refreshOfflineCount();
  }, [refreshOfflineCount]);

  const runEvaluation = useCallback(
    async (currentLoc: LocationPoint, zones: SafeZone[]) => {
      const freshness = gpsFreshness.accept(currentLoc);
      if (freshness.accepted === false) {
        console.warn('[GPS] Ignoring unusable location fix', freshness.reason, freshness.ageMs);
        return;
      }

      const currentPolicy = alertPolicyManager.getConfig();
      const geofenceMonitor = GeofenceMonitor.getInstance();
      const geofenceEval = geofenceMonitor.evaluate(
        currentLoc,
        zones,
        currentPolicy.instant1mExitEmergency ?? false,
        currentPolicy.exitConfirmationsRequired,
        currentPolicy.exitConfirmationDelayMinutes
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
          pairingInfo.kidId || 'child-local',
          assessment.riskFactors[0] || assessment.state,
          protectionState.recordLocation(currentLoc, 'LIVE_GPS')
        );
        setActiveIncident(incident);
        setLastKnownLocation(protectionState.getLastKnownLocation());
      } else if (assessment.state === 'SAFE' || assessment.state === 'RETURNED_TO_SAFE_ZONE') {
        protectionState.resolveIncident();
        setActiveIncident(protectionState.getIncident());
        if (AudioService.getInstance().isSirenRunning()) {
          AudioService.getInstance().stopEmergencySiren();
        }
        setIsSirenActive(false);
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

      if (
        assessment.state === 'DANGER' ||
        assessment.state === 'EMERGENCY' ||
        assessment.state === 'OUTSIDE_ZONE'
      ) {
        OfflineQueueService.getInstance().enqueueEvent(
          assessment.state === 'EMERGENCY' ? 'EMERGENCY' : 'EXIT_CONFIRMED',
          loggedAlert ? loggedAlert.incidentId : `inc_${Date.now()}`,
          pairingInfo.kidId,
          {
            latitude: currentLoc.latitude,
            longitude: currentLoc.longitude,
            riskScore: assessment.riskScore,
            state: assessment.state,
          }
        );
        refreshOfflineCount();
      }

      setHealthStatus(healthMonitor.getHealthDiagnostics(currentLoc));
      setRiskAssessment(assessment);
      setLastKnownLocation(protectionState.getLastKnownLocation());
      return assessment;
    },
    [
      healthStatus.batteryLevel,
      healthStatus.tamperDetected,
      lang,
      pairingInfo.kidId,
      protectionState,
      refreshOfflineCount,
    ]
  );

  const [riskAssessment, setRiskAssessment] = useState(() =>
    RiskEngine.getInstance().assessRisk(
      location,
      GeofenceMonitor.getInstance().evaluate(location, safeZones),
      85,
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
      setShowLocationRationale(!granted);
      if (!granted) {
        setGeoError(
          lang === 'ar'
            ? 'لم يتم منح صلاحية الموقع. لا يمكن تشغيل التتبع حتى تسمح بها من إعدادات Android.'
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
      if (!isSimulatingOutside) {
        protectionState.recordLocation(realLoc, Capacitor.isNativePlatform() ? 'BACKGROUND_GPS' : 'LIVE_GPS');
        setLastKnownLocation(protectionState.getLastKnownLocation());
        setLocation(realLoc);
        setLocationHistory((hist) => [...hist.slice(-30), realLoc]);
        runEvaluation(realLoc, safeZones);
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
  }, [isSimulatingOutside, safeZones, runEvaluation, lang, locationPermissionReady]);

  // R6: a BLOCK_INTERNET_ONLY schedule drives the local VPN. The VPN is still
  // started only with the parent's explicit Android consent — this effect just
  // requests/stops the tunnel, never bypasses that consent.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const bridge = (window as unknown as {
      KidGuardVpn?: { start: () => Promise<void>; stop: () => Promise<void> };
    }).KidGuardVpn;
    if (!bridge) return;
    let disposed = false;
    let wasBlocking = false;
    let appStateHandleRef: { remove: () => void } | null = null;

    const sync = async () => {
      if (disposed) return;
      const policy = await PolicyStore.getInstance().load();
      const blocking = policy.webFilter.enabled || isInternetBlockingSchedule(policy, new Date());
      if (blocking === wasBlocking) return;
      wasBlocking = blocking;
      try {
        await (blocking ? bridge.start() : bridge.stop());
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
    CapApp.addListener('backButton', () => {
      if (pinRequest) {
        cancelPinRequest();
      } else if (isSettingsModalOpen) {
        setIsSettingsModalOpen(false);
      } else if (showLocationRationale) {
        setShowLocationRationale(false);
      } else if (role === 'PARENT' && parentActiveTab !== 'map') {
        setParentActiveTab('map');
      } else {
        void CapApp.exitApp();
      }
    }).then((h) => { handle = h; });
    return () => handle?.remove();
  }, [pinRequest, isSettingsModalOpen, showLocationRationale, role, parentActiveTab]);

  useEffect(() => {
    const checkDeviceHealth = () => {
      const diagnostics = healthMonitor.getHealthDiagnostics(location);
      setHealthStatus(diagnostics);
      if (diagnostics.batteryLevel <= (alertPolicy.batteryAlertThreshold ?? 15)) {
        void alertPolicyManager.sendBatteryAlert(location, diagnostics.batteryLevel);
      }
    };
    checkDeviceHealth();
    const healthTimer = window.setInterval(checkDeviceHealth, 60_000);
    return () => window.clearInterval(healthTimer);
  }, [location, alertPolicy.batteryAlertThreshold, alertPolicy.batterySmsEnabled, alertPolicy.smsMode]);

  const handleChildLocationChange = useCallback(
    (lat: number, lng: number) => {
      const updatedLoc: LocationPoint = {
        ...location,
        latitude: lat,
        longitude: lng,
        timestamp: Date.now(),
      };
      setLocation(updatedLoc);
      setLocationHistory((hist) => [...hist.slice(-30), updatedLoc]);
      runEvaluation(updatedLoc, safeZones);
    },
    [location, safeZones, runEvaluation]
  );

  const handleSaveSafeZone = (zoneData: Omit<SafeZone, 'id' | 'createdAt'>) => {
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
      audioService.stopEmergencySiren();
      setIsSirenActive(false);
    } else {
      audioService.startEmergencySiren();
      setIsSirenActive(true);
    }
  };

  const handleSyncNow = async () => {
    await OfflineQueueService.getInstance().syncQueue();
    setHealthStatus(healthMonitor.getHealthDiagnostics(location));
    refreshOfflineCount();
  };

  const handleRequestCheckIn = () => {
    const request = protectionState.requestCheckIn(pairingInfo.kidId || 'child-local');
    setCheckIn(request);
    setActiveIncident(protectionState.getIncident());
  };

  const handleStartIncident = () => {
    const incident = protectionState.startIncident(
      pairingInfo.kidId || 'child-local',
      'Manually opened by the parent',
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

  const handleGenerateNewPairingCode = () => {
    pairingService.generateNewPairingCode();
    setPairingInfo(pairingService.getPairingInfo());
  };

  const handlePairWithCode = (code: string) => {
    const success = pairingService.pairWithCode(code);
    setPairingInfo(pairingService.getPairingInfo());
    return success;
  };

  const handleRevokeDevice = () => {
    pairingService.revokeDevice();
    setPairingInfo(pairingService.getPairingInfo());
  };

  const handleTriggerSos = () => {
    AudioService.getInstance().startEmergencySiren();
    setIsSirenActive(true);
    const sosLoc: LocationPoint = { ...location, timestamp: Date.now() };
    runEvaluation(sosLoc, safeZones);
  };

  const handleSendManualSms = async () => {
    const phone = alertPolicy.parentPhone.trim();
    if (!phone) {
      window.alert(lang === 'ar' ? 'أضف رقم الوالد أولاً من الإعدادات.' : 'Add the parent phone number first in Settings.');
      return;
    }
    const result = await SmsService.getInstance().sendAlertSms(
      phone,
      alertPolicy.childName,
      'تنبيه يدوي من الطفل / Manual SOS',
      { ...location, timestamp: Date.now() },
      'CONFIRM'
    );
    if (!result.success) {
      window.alert(result.error || (lang === 'ar' ? 'تعذر فتح تطبيق الرسائل.' : 'Could not open the SMS app.'));
    }
  };

  const PIN_IDLE_MS = 60_000;
  const askParentPin = async (scope: string): Promise<boolean> => {
    // One successful PIN grants a short, scoped grace period — not a permanent
    // session-wide bypass on a device shared with a child.
    const fresh = pinUnlocked && Date.now() - pinUnlockedAtRef.current < PIN_IDLE_MS;
    if (!alertPolicy.parentPinHash || fresh) return true;
    setPinDraft('');
    setPinError('');
    return new Promise<boolean>((resolve) => {
      setPinRequest({ scope, resolve });
    });
  };

  const submitPinRequest = async () => {
    if (!pinRequest) return;
    const res = await checkPinGate(pinRequest.scope, pinDraft, alertPolicy.parentPinHash ?? '');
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
        theme === 'light' ? 'light-mode-override' : ''
      }`}
    >
      {showLocationRationale && Capacitor.isNativePlatform() && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-emerald-500/30 bg-slate-900 p-5 text-right shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="location-rationale-title">
            <h2 id="location-rationale-title" className="text-lg font-bold text-emerald-300">السماح بتحديد موقع الطفل</h2>
            <p className="mt-3 text-sm leading-6 text-slate-200">يستخدم KidGuard موقع الجهاز لمراقبة وجود الطفل داخل المناطق الآمنة وتنبيه الوالد عند الخروج منها. يعمل التتبع في الخلفية فقط أثناء تفعيل الحماية، وتظهر إشارة التتبع المستمرة من Android.</p>
            <p className="mt-2 text-xs leading-5 text-slate-400">لن يبدأ التطبيق طلب صلاحية Android قبل ضغطك على زر المتابعة. يمكنك رفض الطلب، لكن التتبع والتنبيهات المرتبطة بالموقع لن تعملا.</p>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setShowLocationRationale(false)} className="flex-1 rounded-xl border border-slate-700 px-3 py-2.5 text-sm text-slate-300">لاحقاً</button>
              <button type="button" onClick={handleLocationPermissionRequest} className="flex-1 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-bold text-white">متابعة والسماح</button>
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
              value={pinDraft}
              onChange={(e) => { setPinDraft(e.target.value); setPinError(''); }}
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

      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        lang={lang}
        setLang={setLang}
        theme={theme}
        setTheme={setTheme}
        alertPolicy={alertPolicy}
        onUpdateAlertPolicy={handleUpdateAlertPolicy}
        healthStatus={healthStatus}
        role={role}
      />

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
            {isBgTracking ? '📡 تتبع خلفي نشط' : '📡 تتبع خلفي متوقف'}
          </div>
        )}

        {/* Simulation banner */}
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

        {role === 'PARENT' ? (
          <ParentDashboard
            location={location}
            riskAssessment={riskAssessment}
            safeZones={safeZones}
            alertHistory={alertHistory}
            healthStatus={healthStatus}
            alertPolicy={alertPolicy}
            pairingInfo={pairingInfo}
            locationHistory={locationHistory}
            lang={lang}
            onSaveSafeZone={handleSaveSafeZone}
            onDeleteSafeZone={handleDeleteSafeZone}
            onUpdateAlertPolicy={handleUpdateAlertPolicy}
            onSyncNow={handleSyncNow}
            onTriggerSiren={handleToggleSiren}
            isSirenActive={isSirenActive}
            onPingLocation={() => runEvaluation(location, safeZones)}
            onGenerateNewPairingCode={handleGenerateNewPairingCode}
            onPairWithCode={handlePairWithCode}
            onRevokeDevice={handleRevokeDevice}
            onChildLocationChange={handleChildLocationChange}
            onOpenSettings={handleOpenSettings}
            activeTab={parentActiveTab}
            onTabChange={setParentActiveTab}
            protectionSlot={
              parentActiveTab === 'protection' ? (
                <ProtectionCenter
                  lang={lang}
                  pinHash={alertPolicy.parentPinHash}
                  onPinChange={(hash) => handleUpdateAlertPolicy({ parentPinHash: hash })}
                  onVpnToggle={(enabled) => {
                    const bridge = (window as unknown as {
                      KidGuardVpn?: { start: () => Promise<void>; stop: () => Promise<void> };
                    }).KidGuardVpn;
                    if (!Capacitor.isNativePlatform() || !bridge) return;
                    void (enabled ? bridge.start() : bridge.stop()).catch((error) =>
                      console.warn('[VPN] toggle failed', error)
                    );
                  }}
                  onAccessibilityCheck={async () => {
                    if (!Capacitor.isNativePlatform()) return null;
                    try {
                      const bridge = (window as unknown as {
                        KidGuardGate?: { isEnabled: () => Promise<{ enabled: boolean }> };
                      }).KidGuardGate;
                      if (!bridge) return false;
                      const res = await bridge.isEnabled();
                      return res.enabled;
                    } catch {
                      return false;
                    }
                  }}
                  blockEvents={blockEvents}
                  onBack={() => setParentActiveTab('map')}
                />
              ) : null
            }
            isPro={proState ? entitlementRef.current.isPro(proState) : false}
            onUpgrade={() => setShowPro(true)}
            pendingOfflineCount={pendingOfflineCount}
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
            childName={alertPolicy.childName}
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

      {showPro && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 backdrop-blur-sm">
          <div className="min-h-full bg-white dark:bg-slate-950">
            <ProScreen
              lang={lang}
              state={proState}
              onBack={() => setShowPro(false)}
              onPurchase={async (planId) => {
                const bridge = (window as unknown as {
                  KidGuardBilling?: { purchase: (o: { planId: string }) => Promise<{ ok: boolean }> };
                }).KidGuardBilling;
                if (!bridge) return;
                try {
                  await bridge.purchase({ planId });
                } catch (error) {
                  console.warn('[Billing] purchase failed', error);
                }
              }}
              onRestore={async () => {
                const bridge = (window as unknown as {
                  KidGuardBilling?: { restore: () => Promise<BillingSnapshot> };
                }).KidGuardBilling;
                if (!bridge) return;
                try {
                  const snap = await bridge.restore();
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