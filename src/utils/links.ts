export type LinkKind = 'site' | 'social' | 'none';

const SOCIAL: Array<[string, string]> = [
  ['instagram.com', 'Instagram'], ['facebook.com', 'Facebook'], ['fb.com', 'Facebook'], ['fb.me', 'Facebook'],
  ['whatsapp.com', 'WhatsApp'], ['wa.me', 'WhatsApp'], ['wa.link', 'WhatsApp'],
  ['tiktok.com', 'TikTok'], ['youtube.com', 'YouTube'], ['youtu.be', 'YouTube'],
  ['linkedin.com', 'LinkedIn'], ['twitter.com', 'X'], ['x.com', 'X'], ['threads.net', 'Threads'],
  ['threads.com', 'Threads'], ['t.me', 'Telegram'], ['pinterest.com', 'Pinterest'], ['kwai.com', 'Kwai'],
  ['linktr.ee', 'Linktree'], ['beacons.ai', 'Beacons'],
];

/** Nome da rede social do link, ou null se não for uma. */
export function socialNetwork(url: string | null | undefined): string | null {
  const raw = (url || '').trim();
  if (!raw) return null;
  try {
    const host = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
    return SOCIAL.find(([d]) => host === d || host.endsWith(`.${d}`))?.[1] ?? null;
  } catch {
    return null;
  }
}

export function linkKind(url: string | null | undefined): LinkKind {
  if (!(url || '').trim()) return 'none';
  return socialNetwork(url) ? 'social' : 'site';
}

/** Link do WhatsApp para celulares brasileiros (DDD + 9 dígitos); null para fixos. */
export function whatsappUrl(phone: string | null | undefined): string | null {
  let d = (phone || '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 12 && d.startsWith('0')) d = d.slice(1);
  return /^[1-9]\d9\d{8}$/.test(d) ? `https://wa.me/55${d}` : null;
}
