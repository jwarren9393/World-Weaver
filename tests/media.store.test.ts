import { describe, expect, it } from 'vitest';
import {
  extensionForMime,
  mediaPathFor,
  OpfsMediaStore,
  sha256Hex,
  type OpfsDirectoryLike,
  type OpfsFileHandleLike,
} from '../src/core/media';

function createInMemoryOpfsDir(): OpfsDirectoryLike {
  const files = new Map<string, Uint8Array>();

  return {
    async getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike> {
      const existing = files.get(name);
      if (!existing && !options?.create) {
        throw new Error(`File not found: ${name}`);
      }
      if (!existing && options?.create) {
        files.set(name, new Uint8Array());
      }
      return {
        async getFile(): Promise<Blob> {
          const data = files.get(name);
          if (!data) throw new Error(`File not found: ${name}`);
          return new Blob([new Uint8Array(data)]);
        },
        async createWritable() {
          const chunks: Uint8Array[] = [];
          return {
            async write(data: Uint8Array | ArrayBuffer | Blob) {
              if (data instanceof Uint8Array) {
                chunks.push(new Uint8Array(data));
              } else if (data instanceof ArrayBuffer) {
                chunks.push(new Uint8Array(data));
              } else {
                chunks.push(new Uint8Array(await data.arrayBuffer()));
              }
            },
            async close() {
              const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
              const merged = new Uint8Array(total);
              let offset = 0;
              for (const c of chunks) {
                merged.set(c, offset);
                offset += c.byteLength;
              }
              files.set(name, merged);
            },
          };
        },
      };
    },
    async removeEntry(name: string) {
      if (!files.delete(name)) {
        throw new Error(`Not found: ${name}`);
      }
    },
    async *keys() {
      for (const k of files.keys()) {
        yield k;
      }
    },
  };
}

describe('OPFS content-addressed media store', () => {
  it('computes deterministic SHA-256 hex digests and paths', async () => {
    const hashA = await sha256Hex(new TextEncoder().encode('world-weaver'));
    const hashB = await sha256Hex(new TextEncoder().encode('world-weaver'));
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(extensionForMime('image/png')).toBe('png');
    expect(mediaPathFor(hashA, 'png')).toBe(`/media/${hashA}.png`);
    expect(mediaPathFor(hashA, 'png', true)).toBe(`/media/${hashA}_thumb.webp`);
  });

  it('stores original + WebP thumbnail, deduplicates identical blobs, and supports get/delete/list', async () => {
    const dir = createInMemoryOpfsDir();
    const store = new OpfsMediaStore({
      getMediaDirectory: async () => dir,
      dimensionReader: async () => ({ width: 2048, height: 1024 }),
      thumbnailer: async () => ({
        blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' }),
        width: 384,
        height: 192,
      }),
    });

    const sampleBlob = new Blob([new Uint8Array([10, 20, 30, 40])], { type: 'image/png' });
    const first = await store.put(sampleBlob, { kind: 'map' });

    expect(first.deduplicated).toBe(false);
    expect(first.asset.width).toBe(2048);
    expect(first.asset.height).toBe(1024);
    expect(first.asset.opfsPath).toBe(`/media/${first.asset.id}.png`);
    expect(first.thumbnail).not.toBeNull();
    expect(first.thumbnail?.opfsPath).toBe(`/media/${first.thumbnail?.id}_thumb.webp`);
    expect(first.thumbnail?.mimeType).toBe('image/webp');

    // Second put of identical bytes should deduplicate
    const second = await store.put(sampleBlob, { kind: 'map' });
    expect(second.deduplicated).toBe(true);
    expect(second.asset.id).toBe(first.asset.id);

    // Exists, list, get, delete
    expect(await store.exists(first.asset.opfsPath)).toBe(true);
    const listed = await store.list();
    expect(listed).toEqual([first.asset.opfsPath, first.thumbnail!.opfsPath].sort());

    const fetched = await store.get(first.asset.opfsPath);
    expect(fetched).not.toBeNull();
    expect(await fetched!.arrayBuffer()).toEqual(await sampleBlob.arrayBuffer());

    expect(await store.delete(first.asset.opfsPath)).toBe(true);
    expect(await store.exists(first.asset.opfsPath)).toBe(false);
  });
});
