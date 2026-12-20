import { LocationPoint } from '../types';
import { randomHex } from './SecurityUtils';
import { hasNative, isNative, KidGuardShare } from './nativeBridge';
import { localeFor, pickLang, readStoredLanguage } from './uiLanguage';

/**
 * Local-only email hand-off. The app never sends mail itself: it opens the
 * system composer so the parent sees and confirms the message. No SMTP
 * credentials, no background upload of the child's location.
 */
export type EmailMode = 'MAILTO';
export interface EmailDispatchResult {
  /**
   * True only when the system mail client was opened with the message
   * pre-filled. Not a delivery confirmation — the parent must still press Send.
   */
  success: boolean;
  /** True when the mail composer was actually opened. */
  handedOff: boolean;
  /** Always false: this app cannot observe email delivery. */
  delivered: false;
  messageId: string;
  recipient: string;
  body: string;
  timestamp: number;
  method: 'mailto';
  error?: string;
}

export class EmailService {
  private static instance: EmailService;
  private logs: EmailDispatchResult[] = [];
  private constructor() {}
  public static getInstance(): EmailService { return this.instance ??= new EmailService(); }

  public mapsUrl(latitude: number, longitude: number): string {
    const lat = Number.isFinite(latitude) ? latitude : 0;
    const lng = Number.isFinite(longitude) ? longitude : 0;
    return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
  }

  public createBody(childName: string, reason: string, location: LocationPoint): string {
    const lang = readStoredLanguage();
    const time = new Date(location?.timestamp || Date.now()).toLocaleString(localeFor(lang));
    const lat = Number.isFinite(location?.latitude) ? location.latitude : 0;
    const lng = Number.isFinite(location?.longitude) ? location.longitude : 0;
    const acc = Number.isFinite(location?.accuracy) ? Math.round(location.accuracy) : 0;
    const coords = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    const maps = this.mapsUrl(lat, lng);
    if (lang === 'fr') {
      return `Alerte KidGuard\nEnfant : ${childName}\nMotif : ${reason}\nHeure : ${time}\nPosition : ${coords}\nPrécision GPS : ±${acc} m\nCarte : ${maps}`;
    }
    if (lang === 'en') {
      return `KidGuard alert\nChild: ${childName}\nReason: ${reason}\nTime: ${time}\nLocation: ${coords}\nGPS accuracy: ±${acc} m\nMap: ${maps}`;
    }
    return `تنبيه KidGuard\nاسم الطفل: ${childName}\nالسبب: ${reason}\nالوقت: ${time}\nالموقع: ${coords}\nدقة GPS: ±${acc}م\nرابط الخريطة: ${maps}`;
  }

  public async sendEmail(recipient: string, subject: string, body: string, _mode?: EmailMode): Promise<boolean> {
    const to = recipient.trim();
    if (!to) return false;
    const href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

    // On device, resolve the scheme natively first: a WebView anchor click on
    // `mailto:` quietly does nothing when no mail client is installed, which
    // used to surface as a false "composer opened" confirmation.
    if (isNative() && hasNative('KidGuardShare')) {
      try {
        const { opened } = await KidGuardShare.openUri({ uri: href });
        return opened;
      } catch (err) {
        console.warn('[EmailService] native mail handoff failed', err);
      }
    }

    try {
      // An anchor click hands the intent to the system mail client; assigning
      // window.location.href would navigate the Capacitor WebView itself and
      // leave the parent looking at ERR_UNKNOWN_URL_SCHEME.
      if (typeof document !== 'undefined' && document.body) {
        const link = document.createElement('a');
        link.href = href;
        link.rel = 'noopener';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return true;
      }
      if (typeof window !== 'undefined') {
        window.open(href, '_blank', 'noopener');
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  public async sendAlert(recipient: string, childName: string, reason: string, location: LocationPoint, _mode?: EmailMode): Promise<EmailDispatchResult> {
    const messageId = `email_${Date.now()}_${randomHex(8)}`;
    const body = this.createBody(childName, reason, location);
    const subject = pickLang(
      `🚨 KidGuard: خروج ${childName} من المنطقة الآمنة`,
      `🚨 KidGuard : sortie de ${childName} de la zone sûre`,
      `🚨 KidGuard: ${childName} left the safe zone`
    );
    const success = await this.sendEmail(recipient, subject, body);
    return this.remember({
      success, handedOff: success, delivered: false,
      messageId, recipient, body, timestamp: Date.now(), method: 'mailto',
      ...(success
        ? {}
        : {
            error: pickLang(
              'تعذّر فتح تطبيق البريد',
              'Impossible d’ouvrir l’application e-mail',
              'Could not open the mail app'
            ),
          }),
    });
  }

  private remember(result: EmailDispatchResult): EmailDispatchResult {
    this.logs.unshift(result);
    if (this.logs.length > 50) this.logs.pop();
    return result;
  }

  public getLogs(): EmailDispatchResult[] { return [...this.logs]; }
}
