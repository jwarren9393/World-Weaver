export interface ThumbnailOptions {
  maxDimension?: number;
  quality?: number;
}

export interface GeneratedThumbnail {
  blob: Blob;
  width: number;
  height: number;
}

export interface ImageDimensions {
  width: number;
  height: number;
}

function fitDimensions(
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
): { width: number; height: number } {
  if (srcWidth <= maxDimension && srcHeight <= maxDimension) {
    return { width: Math.max(1, srcWidth), height: Math.max(1, srcHeight) };
  }
  const scale = maxDimension / Math.max(srcWidth, srcHeight);
  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale)),
  };
}

export async function getImageDimensions(blob: Blob): Promise<ImageDimensions | null> {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    const bitmap = await createImageBitmap(blob);
    const dims = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return dims;
  } catch {
    return null;
  }
}

export async function generateWebpThumbnail(
  blob: Blob,
  options: ThumbnailOptions = {},
): Promise<GeneratedThumbnail | null> {
  const maxDimension = options.maxDimension ?? 384;
  const quality = options.quality ?? 0.8;

  if (typeof createImageBitmap !== 'function') {
    return null;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob);
    const { width, height } = fitDimensions(bitmap.width, bitmap.height, maxDimension);

    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0, width, height);
      const thumbBlob = await canvas.convertToBlob({ type: 'image/webp', quality });
      return { blob: thumbBlob, width, height };
    }

    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0, width, height);
      const thumbBlob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((result) => resolve(result), 'image/webp', quality);
      });
      if (!thumbBlob) return null;
      return { blob: thumbBlob, width, height };
    }

    return null;
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}
