export async function shareText(title: string, text: string, filename: string): Promise<boolean> {
  try {
    const w = window as unknown as {
      KidGuardShare?: {
        shareText: (o: { title: string; text: string; filename: string }) => Promise<{ ok: boolean }>;
      };
    };
    if (!w.KidGuardShare) return false;
    const r = await w.KidGuardShare.shareText({ title, text, filename });
    return r.ok === true;
  } catch {
    return false;
  }
}
