import { LocationPoint } from '../types';
import { randomHex } from './SecurityUtils';

/**
 * Local-only email hand-off. The app never sends mail itself: it opens the
 * system composer so the parent sees and confirms the message. No SMTP
 * credentials, no background upload of the child's location.
 */
export type EmailMode = 'MAILTO';
export interface EmailDispatchResult {
  success: boolean;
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
    return `https://maps.google.com/?q=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  }

  public createBody(childName: string, reason: string, location: LocationPoint): string {
    const time = new Date(location.timestamp || Date.now()).toLocaleString('ar-DZ');
    return `تنبيه KidGuard\nاسم الطفل: ${childName}\nالسبب: ${reason}\nالوقت: ${time}\nالموقع: ${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}\nدقة GPS: ±${Math.round(location.accuracy)}م\nرابط الخريطة: ${this.mapsUrl(location.latitude, location.longitude)}`;
  }

  public async sendEmail(recipient: string, subject: string, body: string, _mode?: EmailMode): Promise<boolean> {
    try {
      const href = `mailto:${encodeURIComponent(recipient.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      window.location.href = href;
      return true;
    } catch {
      return false;
    }
  }

  public async sendAlert(recipient: string, childName: string, reason: string, location: LocationPoint, _mode?: EmailMode): Promise<EmailDispatchResult> {
    const messageId = `email_${Date.now()}_${randomHex(8)}`;
    const body = this.createBody(childName, reason, location);
    const subject = `🚨 KidGuard: خروج ${childName} من المنطقة الآمنة`;
    const success = await this.sendEmail(recipient, subject, body);
    return this.remember({
      success, messageId, recipient, body, timestamp: Date.now(), method: 'mailto',
      ...(success ? {} : { error: 'تعذّر فتح تطبيق البريد' }),
    });
  }

  private remember(result: EmailDispatchResult): EmailDispatchResult {
    this.logs.unshift(result);
    if (this.logs.length > 50) this.logs.pop();
    return result;
  }

  public getLogs(): EmailDispatchResult[] { return [...this.logs]; }
}
