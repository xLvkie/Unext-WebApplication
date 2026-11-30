import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

const PDF_DATA_URL_PREFIX = 'data:application/pdf;base64,';

const SAFE_DOWNLOAD_DATA_URL_PREFIXES = [
  PDF_DATA_URL_PREFIX,
  'data:application/msword;base64,',
  'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,',
  'data:image/png;base64,',
  'data:image/jpeg;base64,',
  'data:image/webp;base64,',
  'data:image/gif;base64,'
] as const;

export function safePdfResourceUrl(
  rawUrl: string | null | undefined,
  sanitizer: DomSanitizer,
  viewerFragment = '#page=1&view=FitH&toolbar=0&navpanes=0&scrollbar=0'
): SafeResourceUrl | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith(PDF_DATA_URL_PREFIX)) {
    return null;
  }

  const withoutPrefix = trimmed.slice(PDF_DATA_URL_PREFIX.length);
  const base64Part = withoutPrefix.split('#')[0].replace(/\s+/g, '');
  if (!base64Part || !/^[A-Za-z0-9+/=]+$/.test(base64Part)) {
    return null;
  }

  const safeFragment =
    viewerFragment && /^#[A-Za-z0-9=&_-]+$/.test(viewerFragment) ? viewerFragment : '';

  return sanitizer.bypassSecurityTrustResourceUrl(
    `${PDF_DATA_URL_PREFIX}${base64Part}${safeFragment}`
  );
}

export function safeExternalHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  const candidate =
    !trimmed.includes(':') && /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function isSafeDownloadUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return false;
  }

  const trimmed = rawUrl.trim();
  const matchedPrefix = SAFE_DOWNLOAD_DATA_URL_PREFIXES.find((prefix) =>
    trimmed.startsWith(prefix)
  );
  if (matchedPrefix) {
    const base64Part = trimmed.slice(matchedPrefix.length).replace(/\s+/g, '');
    return Boolean(base64Part && /^[A-Za-z0-9+/=]+$/.test(base64Part));
  }

  return Boolean(safeExternalHttpUrl(trimmed));
}
