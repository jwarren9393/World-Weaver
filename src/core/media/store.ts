import { sha256Hex } from './hash';
import { extensionForMime, isImageMime, mediaFileNameFor, mediaPathFor } from './mime';
import { generateWebpThumbnail, getImageDimensions } from './thumbnail';
import type {
  GeneratedThumbnail,
  ImageDimensions,
  ThumbnailOptions,
} from './thumbnail';
import type {
  MediaRecordMeta,
  OpfsDirectoryLike,
  PutMediaOptions,
  PutMediaResult,
  ThumbnailResult,
} from './types';

export interface MediaStoreDeps {
  getMediaDirectory?: () => Promise<OpfsDirectoryLike>;
  thumbnailer?: (blob: Blob, options?: ThumbnailOptions) => Promise<GeneratedThumbnail | null>;
  dimensionReader?: (blob: Blob) => Promise<ImageDimensions | null>;
}

async function defaultGetMediaDirectory(): Promise<OpfsDirectoryLike> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    throw new Error('Origin Private File System (OPFS) is unavailable in this browser.');
  }
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('media', { create: true });
  return dir as unknown as OpfsDirectoryLike;
}

function fileNameFromOpfsPath(opfsPath: string): string {
  const trimmed = opfsPath.replace(/^\/+/, '');
  const candidate = trimmed.startsWith('media/') ? trimmed.slice('media/'.length) : trimmed;
  if (
    !candidate ||
    candidate === '.' ||
    candidate === '..' ||
    candidate.includes('/') ||
    candidate.includes('\\')
  ) {
    throw new Error(`Invalid OPFS media path: "${opfsPath}"`);
  }
  return candidate;
}

export class OpfsMediaStore {
  private readonly getMediaDirectory: () => Promise<OpfsDirectoryLike>;
  private readonly thumbnailer: (
    blob: Blob,
    options?: ThumbnailOptions,
  ) => Promise<GeneratedThumbnail | null>;
  private readonly dimensionReader: (blob: Blob) => Promise<ImageDimensions | null>;

  constructor(deps: MediaStoreDeps = {}) {
    this.getMediaDirectory = deps.getMediaDirectory ?? defaultGetMediaDirectory;
    this.thumbnailer = deps.thumbnailer ?? generateWebpThumbnail;
    this.dimensionReader = deps.dimensionReader ?? getImageDimensions;
  }

  async exists(opfsPath: string): Promise<boolean> {
    const dir = await this.getMediaDirectory();
    const fileName = fileNameFromOpfsPath(opfsPath);
    try {
      await dir.getFileHandle(fileName, { create: false });
      return true;
    } catch {
      return false;
    }
  }

  async put(blob: Blob, options: PutMediaOptions): Promise<PutMediaResult> {
    const buffer = await blob.arrayBuffer();
    const id = await sha256Hex(buffer);
    const mimeType = blob.type || 'application/octet-stream';
    const ext = extensionForMime(mimeType);
    const fileName = mediaFileNameFor(id, ext, false);
    const opfsPath = mediaPathFor(id, ext, false);

    const dir = await this.getMediaDirectory();
    const alreadyExists = await this.exists(opfsPath);

    if (!alreadyExists) {
      const handle = await dir.getFileHandle(fileName, { create: true });
      const writable = await handle.createWritable();
      try {
        await writable.write(new Uint8Array(buffer));
        await writable.close();
      } catch (err) {
        try {
          await writable.abort?.();
        } catch {
          // ignore abort failure
        }
        throw err;
      }
    }

    const dims = isImageMime(mimeType) ? await this.dimensionReader(blob) : null;
    const asset: MediaRecordMeta = {
      id,
      kind: options.kind,
      mimeType,
      byteSize: buffer.byteLength,
      width: dims?.width ?? null,
      height: dims?.height ?? null,
      opfsPath,
    };

    let thumbnail: ThumbnailResult | null = null;
    const shouldThumb = options.generateThumbnail !== false && isImageMime(mimeType);
    if (shouldThumb) {
      const generated = await this.thumbnailer(blob, {
        maxDimension: options.thumbnailMaxDimension,
        quality: options.thumbnailQuality,
      });

      if (generated) {
        const thumbBytes = await generated.blob.arrayBuffer();
        const thumbId = await sha256Hex(thumbBytes);
        const thumbMimeType = generated.blob.type || 'image/webp';
        const thumbExt = extensionForMime(thumbMimeType);
        const thumbFileName = `${thumbId}_thumb.${thumbExt}`;
        const thumbOpfsPath = `/media/${thumbFileName}`;
        if (!(await this.exists(thumbOpfsPath))) {
          const thumbHandle = await dir.getFileHandle(thumbFileName, { create: true });
          const thumbWritable = await thumbHandle.createWritable();
          try {
            await thumbWritable.write(new Uint8Array(thumbBytes));
            await thumbWritable.close();
          } catch (err) {
            try {
              await thumbWritable.abort?.();
            } catch {
              // ignore abort failure
            }
            throw err;
          }
        }
        thumbnail = {
          id: thumbId,
          kind: 'thumb',
          mimeType: thumbMimeType,
          byteSize: thumbBytes.byteLength,
          width: generated.width,
          height: generated.height,
          opfsPath: thumbOpfsPath,
        };
      }
    }

    return {
      asset,
      thumbnail,
      deduplicated: alreadyExists,
    };
  }

  async putAtPath(opfsPath: string, data: Blob | Uint8Array | ArrayBuffer): Promise<void> {
    const dir = await this.getMediaDirectory();
    const fileName = fileNameFromOpfsPath(opfsPath);
    const handle = await dir.getFileHandle(fileName, { create: true });
    const writable = await handle.createWritable();
    try {
      const payload = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
      await writable.write(payload);
      await writable.close();
    } catch (err) {
      try {
        await writable.abort?.();
      } catch {
        // ignore abort failure
      }
      throw err;
    }
  }

  async get(opfsPath: string): Promise<Blob | null> {
    const dir = await this.getMediaDirectory();
    const fileName = fileNameFromOpfsPath(opfsPath);
    try {
      const handle = await dir.getFileHandle(fileName, { create: false });
      return await handle.getFile();
    } catch {
      return null;
    }
  }

  async getObjectUrl(opfsPath: string): Promise<string | null> {
    const blob = await this.get(opfsPath);
    if (!blob) return null;
    return URL.createObjectURL(blob);
  }

  async delete(opfsPath: string): Promise<boolean> {
    const dir = await this.getMediaDirectory();
    const fileName = fileNameFromOpfsPath(opfsPath);
    try {
      await dir.removeEntry(fileName);
      return true;
    } catch {
      return false;
    }
  }

  async list(): Promise<string[]> {
    const dir = await this.getMediaDirectory();
    const paths: string[] = [];
    for await (const key of dir.keys()) {
      paths.push(`/media/${key}`);
    }
    paths.sort();
    return paths;
  }
}

export const mediaStore = new OpfsMediaStore();
