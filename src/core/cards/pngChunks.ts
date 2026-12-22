const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Minimal valid 1x1 transparent PNG used when exporting a card without an existing portrait
const FALLBACK_1X1_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = (CRC_TABLE[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

export function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

export function extractPngTextChunk(bytes: Uint8Array, keyword: string): string | null {
  if (!isPngBytes(bytes)) {
    throw new Error('Not a valid PNG file.');
  }

  let offset = PNG_SIGNATURE.length;
  const decoder = new TextDecoder('latin1');

  while (offset + 12 <= bytes.length) {
    const length = readUint32BE(bytes, offset);
    const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;

    if (dataEnd + 4 > bytes.length) break;

    if (type === 'tEXt') {
      const chunkData = bytes.subarray(dataStart, dataEnd);
      const nullIdx = chunkData.indexOf(0);
      if (nullIdx > 0) {
        const key = decoder.decode(chunkData.subarray(0, nullIdx));
        if (key === keyword) {
          return decoder.decode(chunkData.subarray(nullIdx + 1));
        }
      }
    }

    if (type === 'IEND') break;
    offset = dataEnd + 4;
  }

  return null;
}

function encodeLatin1(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function embedPngTextChunk(
  sourceBytes: Uint8Array | null,
  keyword: string,
  textValue: string,
  stripKeywords: readonly string[] = [],
): Uint8Array {
  const base = sourceBytes && isPngBytes(sourceBytes) ? sourceBytes : FALLBACK_1X1_PNG;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('latin1');

  const keyBytes = encodeLatin1(keyword);
  const valBytes = encodeLatin1(textValue);
  const chunkData = new Uint8Array(keyBytes.length + 1 + valBytes.length);
  chunkData.set(keyBytes, 0);
  chunkData[keyBytes.length] = 0;
  chunkData.set(valBytes, keyBytes.length + 1);

  const typeBytes = encoder.encode('tEXt');
  const crcInput = new Uint8Array(4 + chunkData.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(chunkData, 4);
  const chunkCrc = crc32(crcInput);

  const newChunk = new Uint8Array(12 + chunkData.length);
  writeUint32BE(newChunk, 0, chunkData.length);
  newChunk.set(typeBytes, 4);
  newChunk.set(chunkData, 8);
  writeUint32BE(newChunk, 8 + chunkData.length, chunkCrc);

  // Copy all chunks except existing tEXt with the same keyword (or any stripKeywords), inserting new chunk before IEND
  const keywordsToStrip = new Set<string>([keyword, ...stripKeywords]);
  const parts: Uint8Array[] = [base.subarray(0, PNG_SIGNATURE.length)];
  let offset = PNG_SIGNATURE.length;
  let inserted = false;

  while (offset + 12 <= base.length) {
    const length = readUint32BE(base, offset);
    const type = decoder.decode(base.subarray(offset + 4, offset + 8));
    const totalChunkLen = 12 + length;
    if (offset + totalChunkLen > base.length) break;

    const fullChunk = base.subarray(offset, offset + totalChunkLen);

    if (type === 'tEXt') {
      const chunkPayload = base.subarray(offset + 8, offset + 8 + length);
      const nullIdx = chunkPayload.indexOf(0);
      const existingKey = nullIdx > 0 ? decoder.decode(chunkPayload.subarray(0, nullIdx)) : '';
      if (keywordsToStrip.has(existingKey)) {
        offset += totalChunkLen;
        continue;
      }
    }

    if (type === 'IEND' && !inserted) {
      parts.push(newChunk);
      inserted = true;
    }

    parts.push(fullChunk);
    offset += totalChunkLen;
    if (type === 'IEND') break;
  }

  if (!inserted) {
    parts.push(newChunk);
  }

  const totalLen = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}
