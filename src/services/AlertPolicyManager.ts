import { AlertPolicyConfig, LocationPoint, LoggedAlert, RiskAssessment } from '../types';
import { SmsService } from './SmsService';
import { EmailService } from './EmailService';
import { AudioService } from './AudioService';
import { randomHex } from './SecurityUtils';
import { secureGet, secureSet } from './SecureStore';
import { pickLang, readStoredLanguage } from './uiLanguage';
import { displayChildName } from './childName';

const ALERT_POLICY_KEY = 'kidguard_alert_policy';
const BATTERY_ALERT_KEY = 'kidguard.battery.alert.v1';

export class AlertPolicyManager {
  private static instance: AlertPolicyManager;

  private config: AlertPolicyConfig = {
    firstExitAlertEnabled: true,
    triggerEmergencyOnExit: true,
    // Safety default: require confirmed geofence exit before emergency escalation.
    instant1mExitEmergency: false,
    autoSmsLocationOnExit: false,
    smsMode: 'CONFIRM',
    // Mail hand-off is opt-in and always goes through the system composer.
    emailEnabled: false,
    emailMode: 'MAILTO',
    emailSender: '',
    emailRecipient: '',
    emailSmtpHost: '',
    emailSmtpPort: 587,
    emailSmtpUsername: '',
    exitConfirmationsRequired: 3,
    exitConfirmationDelayMinutes: 0,
    followUpIntervalMinutes: 5,
    maxFollowUpAlerts: 3,
    resetOnReturn: true,
    soundAlertEnabled: true,
    vibrationEnabled: true,
    smsEnabled: true,
    batterySmsEnabled: true,
    batteryAlertThreshold: 15,
    testModeEnabled: false,
    parentPhone: '',
    childName: 'طفل / Child',
    parentPinHash: '',
  };

  private activeIncidentId: string | null = null;
  // Two independent counters: the first alert is a distinct event from the
  // follow-up budget. Sharing one counter made a suppressed first alert
  // consume a follow-up slot (2 follow-ups instead of maxFollowUpAlerts).
  private firstAlertDone: boolean = false;
  private followUpsSent: number = 0;
  private lastAlertTimestamp: number = 0;
  private alertHistory: LoggedAlert[] = [];
  private lastBatteryAlertTimestamp = 0;

  private hydrated = false;
  private updatedFields = new Set<string>();
  private historyQueue: Promise<void> = Promise.resolve();

  private constructor() {
    void this.hydrateAlertHistory();
    void secureGet(BATTERY_ALERT_KEY)
      .then((raw) => { if (raw) this.lastBatteryAlertTimestamp = Number(raw) || 0; })
      .catch(() => undefined);
  }

  public static getInstance(): AlertPolicyManager {
    if (!AlertPolicyManager.instance) {
      AlertPolicyManager.instance = new AlertPolicyManager();
    }
    return AlertPolicyManager.instance;
  }

  public getConfig(): AlertPolicyConfig {
    return { ...this.config };
  }

  public updateConfig(newConfig: Partial<AlertPolicyConfig>): void {
    for (const k of Object.keys(newConfig) as Array<keyof AlertPolicyConfig>) {
      this.updatedFields.add(k);
    }
    this.config = { ...this.config, ...newConfig };
    this.saveConfig();
  }

  private saveConfig(): void {
    // PIN hash and contact details are sensitive: never leave them in the
    // plaintext WebView store on a native build.
    void secureSet(ALERT_POLICY_KEY, JSON.stringify(this.config)).catch(() => undefined);
  }

  /** Async hydration from encrypted storage; safe to call more than once.
   *  Fields updated before hydration completes win over stored values, so a
   *  racing updateConfig() (incl. PIN hash) is never silently reverted. */
  public async hydrate(): Promise<void> {
    if (this.hydrated) return;
    this.hydrated = true;
    let saved: string | null = null;
    try {
      saved = await secureGet(ALERT_POLICY_KEY);
    } catch {
      return;
    }
    if (!saved) return;
    try {
      const parsed = JSON.parse(saved) as Partial<AlertPolicyConfig>;
      const merged = { ...this.config, ...parsed };
      for (const k of this.updatedFields) {
        (merged as unknown as Record<string, unknown>)[k] =
          (this.config as unknown as Record<string, unknown>)[k];
      }
      this.config = merged;
    } catch {
      // keep defaults if the stored value is corrupt
    }
  }

  private saveAlertHistory(): void {
    const snapshot = JSON.stringify(this.alertHistory.slice(0, 50));
    this.historyQueue = this.historyQueue
      .then(() => secureSet('kidguard_alert_history', snapshot))
      .catch((e) => console.warn('Failed to save alert history', e));
  }

  private async hydrateAlertHistory(): Promise<void> {
    try {
      const saved = await secureGet('kidguard_alert_history');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) this.alertHistory = parsed;
      }
    } catch (e) {
      console.warn('Failed to load alert history', e);
    }
  }

  private triggerVibration(): void {
    if (!this.config.vibrationEnabled) return;
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate([200, 100, 200, 100, 400]);
      }
    } catch {
      // ignore
    }
  }

  private triggerSoundAlert(): void {
    if (!this.config.soundAlertEnabled) return;
    try {
      AudioService.getInstance().playUiBeep();
    } catch {
      // ignore
    }
  }

  public async evaluateAndDispatch(
    assessment: RiskAssessment,
    location: LocationPoint,
    opts?: { force?: boolean }
  ): Promise<LoggedAlert | null> {
    if (assessment.state === 'SAFE' || assessment.state === 'RETURNED_TO_SAFE_ZONE') {
      // The incident is over the moment the child is back in a safe zone, so it
      // must always be closed. Gating this on `resetOnReturn` left the incident
      // open forever when the parent turned that option off: follow-ups hit
      // maxFollowUpAlerts once and then every later exit — for the rest of the
      // session — returned early with no alert at all. `resetOnReturn` now only
      // documents that behaviour; safety beats the preference.
      if (this.activeIncidentId) {
        this.activeIncidentId = null;
        this.firstAlertDone = false;
        this.followUpsSent = 0;
        this.lastAlertTimestamp = 0;
      }
      return null;
    }

    const now = Date.now();

    if (!this.activeIncidentId) {
      this.activeIncidentId = `inc_${now}_${randomHex(8)}`;
      this.firstAlertDone = false;
      this.followUpsSent = 0;
      this.lastAlertTimestamp = 0;
    }

    if (!this.firstAlertDone) {
      if (!this.config.firstExitAlertEnabled && !opts?.force) {
        // The first exit alert is disabled: mark it handled so follow-ups can
        // still fire, but do NOT spend a follow-up slot on it.
        this.firstAlertDone = true;
        this.lastAlertTimestamp = now;
        return null;
      }
    } else if (!opts?.force) {
      if (this.followUpsSent >= this.config.maxFollowUpAlerts) return null;
      const elapsedMinutes = (now - this.lastAlertTimestamp) / (1000 * 60);
      if (elapsedMinutes < this.config.followUpIntervalMinutes) return null;
    }

    const incidentId = this.activeIncidentId;
    const title = `[${assessment.riskLevel}] ${
      assessment.state === 'EMERGENCY'
        ? pickLang('تنبيه طوارئ قسوى!', 'Alerte d’urgence critique !', 'Critical emergency alert!')
        : pickLang('تنبيه خروج من المنطقة الآمنة', 'Alerte : sortie de la zone sûre', 'Safe-zone exit alert')
    }`;
    const reason =
      assessment.riskFactors.length > 0
        ? assessment.riskFactors[0]
        : pickLang('خروج من المنطقة الآمنة', 'Sortie de la zone sûre', 'Left the safe zone');
    const child = displayChildName(this.config.childName, readStoredLanguage());
    const message = `${child}: ${reason}`;

    this.triggerVibration();
    this.triggerSoundAlert();

    let smsHandedOff = false;
    let emailHandedOff = false;

    if (this.config.emailEnabled && this.config.emailRecipient) {
      const res = await EmailService.getInstance().sendAlert(
        this.config.emailRecipient,
        child,
        reason,
        location,
        'MAILTO'
      );
      emailHandedOff = res.handedOff;
      if (!res.success) console.warn('[Alert] Email failed; falling back to SMS composer');
    }
    if (!emailHandedOff && this.config.smsEnabled && this.config.parentPhone) {
      // SMS remains an explicit composer fallback only; no direct SMS is sent.
      const res = await SmsService.getInstance().sendAlertSms(this.config.parentPhone, child, reason, location, 'CONFIRM');
      smsHandedOff = res.handedOff;
    }

    const mapsLink = SmsService.getInstance().generateMapsUrl(
      location.latitude,
      location.longitude
    );

    const loggedAlert: LoggedAlert = {
      id: `alt_${now}_${randomHex(8)}`,
      incidentId,
      title,
      message,
      level: assessment.riskLevel,
      location,
      timestamp: now,
      smsHandedOff,
      emailHandedOff,
      mapsLink,
    };

    if (!this.firstAlertDone) {
      this.firstAlertDone = true;
    } else {
      this.followUpsSent++;
    }
    this.lastAlertTimestamp = now;
    this.alertHistory.unshift(loggedAlert);
    if (this.alertHistory.length > 100) this.alertHistory.pop();
    this.saveAlertHistory();

    return loggedAlert;
  }

  public async sendBatteryAlert(location: LocationPoint, batteryLevel: number): Promise<boolean> {
    const threshold = this.config.batteryAlertThreshold ?? 15;
    if (!this.config.batterySmsEnabled || batteryLevel > threshold || !this.config.parentPhone) return false;
    const now = Date.now();
    if (now - this.lastBatteryAlertTimestamp < 6 * 60 * 60 * 1000) return false;
    const lang = readStoredLanguage();
    const result = await SmsService.getInstance().sendAlertSms(
      this.config.parentPhone,
      displayChildName(this.config.childName, lang),
      pickLang(
        `انخفاض حاد في البطارية: ${batteryLevel}%`,
        `Batterie très faible : ${batteryLevel}%`,
        `Battery critically low: ${batteryLevel}%`
      ),
      location,
      'CONFIRM'
    );
    if (!result.success) {
      // Do not burn the 6h suppression window on a failed composer open.
      console.warn('[Alert] Battery SMS composer failed; nothing queued (local-only)');
      return false;
    }
    this.lastBatteryAlertTimestamp = now;
    void secureSet(BATTERY_ALERT_KEY, String(now)).catch(() => undefined);
    return true;
  }

  public getAlertHistory(): LoggedAlert[] {
    return [...this.alertHistory];
  }

  public clearAlertHistory(): void {
    this.alertHistory = [];
    this.saveAlertHistory();
  }

  /** Validate Algerian mobile: +2135/6/7XXXXXXXX or 05/06/07XXXXXXXX */
  public static isValidAlgeriaPhone(phone: string): boolean {
    const cleaned = phone.replace(/[\s\-()]/g, '');
    return /^(\+213|0)[5-7]\d{8}$/.test(cleaned);
  }
}