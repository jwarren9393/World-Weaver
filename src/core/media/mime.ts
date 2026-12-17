const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'application/json': 'json',
  'text/plain': 'txt',
  'application/pdf': 'pdf',
};

export function extensionForMime(mimeType: string): string {
  const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return MIME_TO_EXT[normalized] ?? 'bin';
}

export function isImageMime(mimeType: string): boolean {
  const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return normalized.startsWith('image/') && normalized !== 'image/svg+xml';
}

export function mediaFileNameFor(sha256: string, ext: string, isThumb = false): string {
  if (isThumb) {
    return `${sha256}_thumb.webp`;
  }
  return `${sha256}.${ext}`;
}

export function mediaPathFor(sha256: string, ext: string, isThumb = false): string {
  return `/media/${mediaFileNameFor(sha256, ext, isThumb)}`;
}
