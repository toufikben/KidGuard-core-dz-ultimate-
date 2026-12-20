import { LocationPoint } from '../types';
import { randomHex } from './SecurityUtils';
import { hasNative, isNative, KidGuardShare } from './nativeBridge';
import { localeFor, pickLang, readStoredLanguage } from './uiLanguage';

export interface SmsDispatchResult {
  /**
   * True only when the system SMS composer was opened with the message
   * pre-filled. It does NOT mean the message was sent — the parent still has
   * to tap Send — so it must never be rendered as "sent successfully".
   */
  success: boolean;
  /** True when the system composer was actually opened (handoff happened). */
  handedOff: boolean;
  /** Always false: this app cannot observe SMS delivery. */
  delivered: false;
  messageId: string;
  phoneNumber: string;
  body: string;
  timestamp: number;
  error?: string;
  method?: 'direct_sms' | 'sms_link' | 'simulated';
}

export type SmsSendMode = 'CONFIRM';

export class SmsService {
  private static instance: SmsService;
  private dispatchLogs: SmsDispatchResult[] = [];

  private constructor() {}

  public static getInstance(): SmsService {
    if (!SmsService.instance) {
      SmsService.instance = new SmsService();
    }
    return SmsService.instance;
  }

  public generateMapsUrl(latitude: number, longitude: number): string {
    return `https://maps.google.com/?q=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  }

  public createAlertSmsBody(
    childName: string,
    reason: string,
    location: LocationPoint
  ): string {
    const lang = readStoredLanguage();
    const mapsLink = this.generateMapsUrl(location.latitude, location.longitude);
    const acc = Math.round(location.accuracy);
    const latStr = location.latitude.toFixed(6);
    const lngStr = location.longitude.toFixed(6);
    const timeStr = new Date().toLocaleString(localeFor(lang), {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    });

    if (lang === 'fr') {
      return `🚨 [KidGuard DZ] Alerte position enfant
Nom : ${childName}
Motif : ${reason}
⏰ Heure : ${timeStr}
📍 Latitude : ${latStr}
📍 Longitude : ${lngStr}
🎯 Précision : ±${acc} m
🔗 Carte : ${mapsLink}`;
    }
    if (lang === 'en') {
      return `🚨 [KidGuard DZ] Child location alert
Name: ${childName}
Reason: ${reason}
⏰ Time: ${timeStr}
📍 Latitude: ${latStr}
📍 Longitude: ${lngStr}
🎯 Accuracy: ±${acc} m
🔗 Map: ${mapsLink}`;
    }
    return `🚨 [KidGuard DZ] تنبيه موقع الطفل
الاسم: ${childName}
السبب: ${reason}
⏰ الوقت: ${timeStr}
📍 خط العرض: ${latStr}
📍 خط الطول: ${lngStr}
🎯 الدقة: ±${acc}م
🔗 الخريطة: ${mapsLink}`;
  }

  /** Normalize 05xxxxxxxx or 2135xxxxxxxx to +2135xxxxxxxx. */
  public normalizePhone(phone: string): string {
    let cleaned = phone.replace(/[\s\-()]/g, '');
    if (cleaned.startsWith('0') && cleaned.length === 10) {
      cleaned = '+213' + cleaned.slice(1);
    }
    if (!cleaned.startsWith('+') && cleaned.startsWith('213')) {
      cleaned = '+' + cleaned;
    }
    return cleaned;
  }

  private remember(result: SmsDispatchResult): SmsDispatchResult {
    this.dispatchLogs.unshift(result);
    if (this.dispatchLogs.length > 50) this.dispatchLogs.pop();
    return result;
  }

  /**
   * Hands the message to the system SMS composer.
   *
   * On device we go through the native plugin: a WebView anchor click to `sms:`
   * resolves to nothing when the ROM ships no SMS handler, yet the old code
   * still reported "composer opened". The native side resolves the intent
   * first, so `handedOff` reflects reality. In a browser preview there is no
   * way to resolve the scheme, so the anchor click is the best handoff we can
   * make and it stays opt-in by platform.
   */
  private async openSmsComposer(
    phoneNumber: string,
    body: string,
    messageId: string
  ): Promise<SmsDispatchResult> {
    const smsUri = `sms:${phoneNumber}?body=${encodeURIComponent(body)}`;

    if (isNative() && hasNative('KidGuardShare')) {
      try {
        const { opened } = await KidGuardShare.openUri({ uri: smsUri });
        return this.remember({
          success: opened,
          handedOff: opened,
          delivered: false,
          messageId,
          phoneNumber,
          body,
          timestamp: Date.now(),
          method: 'sms_link',
          ...(opened
            ? {}
            : {
                error: pickLang(
                  'لا يوجد تطبيق رسائل على هذا الجهاز',
                  'Aucune application de messagerie sur cet appareil',
                  'No messaging app on this device'
                ),
              }),
        });
      } catch (err) {
        console.warn('[SmsService] native SMS handoff failed', err);
      }
    }

    try {
      if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.body) {
        const link = document.createElement('a');
        link.href = smsUri;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return this.remember({
          success: true,
          handedOff: true,
          delivered: false,
          messageId,
          phoneNumber,
          body,
          timestamp: Date.now(),
          method: 'sms_link',
        });
      }
    } catch (err) {
      console.warn('[SmsService] SMS composer failed', err);
    }

    return this.remember({
      success: false,
      handedOff: false,
      delivered: false,
      messageId,
      phoneNumber,
      body,
      timestamp: Date.now(),
      error: pickLang(
        'تعذر فتح تطبيق الرسائل على هذا الجهاز',
        'Impossible d’ouvrir l’application de messagerie sur cet appareil',
        'Could not open the messaging app on this device'
      ),
      method: 'simulated',
    });
  }

  public async sendAlertSms(
    phoneNumber: string,
    childName: string,
    reason: string,
    location: LocationPoint,
    mode: SmsSendMode = 'CONFIRM'
  ): Promise<SmsDispatchResult> {
    const messageId = `sms_${Date.now()}_${randomHex(8)}`;
    const body = this.createAlertSmsBody(childName, reason, location);
    const cleanPhone = this.normalizePhone(phoneNumber);

    if (!cleanPhone) {
      return {
        success: false,
        handedOff: false,
        delivered: false,
        messageId,
        phoneNumber,
        body,
        timestamp: Date.now(),
        error: pickLang(
          'رقم هاتف الوالد غير مكوّن',
          'Le numéro du parent n’est pas configuré',
          'Parent phone number is not configured'
        ),
        method: 'simulated',
      };
    }
    if (!/^\+?\d{7,15}$/.test(cleanPhone)) {
      return {
        success: false,
        handedOff: false,
        delivered: false,
        messageId,
        phoneNumber,
        body,
        timestamp: Date.now(),
        error: pickLang(
          'رقم هاتف الوالد غير صالح',
          'Le numéro du parent est invalide',
          'Parent phone number is invalid'
        ),
        method: 'simulated',
      };
    }

    // Only the system composer is used. The parent reviews and taps Send;
    // no background/direct SMS is ever sent by this app.
    return this.openSmsComposer(cleanPhone, body, messageId);
  }

  public getLogs(): SmsDispatchResult[] {
    return [...this.dispatchLogs];
  }
}
