export type MediaKind = 'map' | 'portrait' | 'art' | 'thumb' | 'attachment';

export interface MediaRecordMeta {
  id: string;
  kind: MediaKind;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  opfsPath: string;
}

export interface ThumbnailResult extends MediaRecordMeta {
  kind: 'thumb';
  mimeType: 'image/webp';
}

export interface PutMediaOptions {
  kind: MediaKind;
  generateThumbnail?: boolean;
  thumbnailMaxDimension?: number;
  thumbnailQuality?: number;
}

export interface PutMediaResult {
  asset: MediaRecordMeta;
  thumbnail: ThumbnailResult | null;
  deduplicated: boolean;
}

export interface OpfsWritableLike {
  write(data: Uint8Array | ArrayBuffer | Blob): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}

export interface OpfsFileHandleLike {
  getFile(): Promise<Blob>;
  createWritable(): Promise<OpfsWritableLike>;
}

export interface OpfsDirectoryLike {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike>;
  removeEntry(name: string): Promise<void>;
  keys(): AsyncIterable<string>;
}
