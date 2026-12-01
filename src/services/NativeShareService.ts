import { hasNative, KidGuardShare } from './nativeBridge';

export async function shareText(title: string, text: string, filename: string): Promise<boolean> {
  try {
    if (!hasNative('KidGuardShare')) return false;
    const r = await KidGuardShare.shareText({ title, text, filename });
    return r.ok === true;
  } catch {
    return false;
  }
}
