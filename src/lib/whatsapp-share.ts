export type WaShareOutcome = 'shared' | 'cancelled' | 'opened' | 'copied' | 'blocked';

export type ShareOrOpenWaParams = {
  title?: string;
  text: string;
  url?: string;
  phone?: string;
};

const MAX_WA_TEXT_LENGTH = 2000;

export function normalizeWaPhone(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  if (normalized.length < 10 || normalized.length > 15) return '';
  return normalized;
}

export function buildWaUrl(phone: string, text: string): string {
  const normalizedPhone = normalizeWaPhone(phone);
  const encoded = encodeURIComponent(String(text ?? ''));
  return normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to legacy copy
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { name?: string; message?: string };
  return e.name === 'AbortError' || /abort|cancel/i.test(String(e.message || ''));
}

export async function shareOrOpenWa({ title, text, url, phone }: ShareOrOpenWaParams): Promise<WaShareOutcome> {
  const baseText = String(text ?? '');
  const link = String(url ?? '').trim();
  const fullText = link ? `${baseText}\n${link}` : baseText;

  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { share?: (data: ShareData) => Promise<void> })
    : null;

  if (nav && typeof nav.share === 'function') {
    try {
      const payload: ShareData = { text: baseText };
      if (title) payload.title = title;
      if (link) payload.url = link;
      await nav.share(payload);
      return 'shared';
    } catch (error) {
      if (isAbortError(error)) return 'cancelled';
      // fallback to wa.me / clipboard below
    }
  }

  if (fullText.length > MAX_WA_TEXT_LENGTH) {
    if (await copyToClipboard(fullText)) return 'copied';
  }

  if (typeof window !== 'undefined') {
    const win = window.open(buildWaUrl(phone || '', fullText), '_blank', 'noopener,noreferrer');
    if (win) return 'opened';
    if (await copyToClipboard(fullText)) return 'copied';
  }

  return 'blocked';
}
