import {
  ENCRYPTED_ENVELOPE_FORMAT,
  SyncError,
  type EncryptedLedgerEnvelope,
  type WorldLedgerV1,
} from './types';

export const PBKDF2_ITERATIONS = 250_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const CHUNK_SIZE = 0x8000;

export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    let chunk = '';
    for (let j = 0; j < slice.length; j += 1) {
      const byte = slice[j];
      if (byte !== undefined) {
        chunk += String.fromCharCode(byte);
      }
    }
    parts.push(chunk);
  }
  return btoa(parts.join(''));
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedLedgerEnvelope {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  const iterations = obj['iterations'];
  return (
    obj['format'] === ENCRYPTED_ENVELOPE_FORMAT &&
    obj['version'] === 1 &&
    obj['kdf'] === 'PBKDF2-SHA256' &&
    typeof iterations === 'number' &&
    Number.isInteger(iterations) &&
    iterations >= 100_000 &&
    iterations <= 2_000_000 &&
    typeof obj['salt'] === 'string' &&
    typeof obj['iv'] === 'string' &&
    typeof obj['ciphertext'] === 'string'
  );
}

export async function encryptLedger(
  ledger: WorldLedgerV1,
  passphrase: string,
): Promise<EncryptedLedgerEnvelope> {
  if (!passphrase) {
    throw new SyncError(
      'PASSPHRASE_REQUIRED',
      'Enter your encryption passphrase before pushing an encrypted snapshot.',
    );
  }

  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const plaintext = new TextEncoder().encode(JSON.stringify(ledger));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintext),
  );

  return {
    format: ENCRYPTED_ENVELOPE_FORMAT,
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

export async function decryptLedger(
  envelope: EncryptedLedgerEnvelope,
  passphrase: string,
): Promise<WorldLedgerV1> {
  if (!passphrase) {
    throw new SyncError(
      'PASSPHRASE_REQUIRED',
      'This cloud snapshot is encrypted. Enter your passphrase to pull it.',
    );
  }

  try {
    if (
      !Number.isInteger(envelope.iterations) ||
      envelope.iterations < 100_000 ||
      envelope.iterations > 2_000_000
    ) {
      throw new SyncError('INVALID_SNAPSHOT', 'Invalid encryption iteration count.');
    }
    const salt = base64ToBytes(envelope.salt);
    const iv = base64ToBytes(envelope.iv);
    if (salt.byteLength !== SALT_BYTES || iv.byteLength !== IV_BYTES) {
      throw new SyncError('INVALID_SNAPSHOT', 'Invalid encryption salt or IV length.');
    }
    const ciphertext = base64ToBytes(envelope.ciphertext);
    const key = await deriveAesKey(passphrase, salt, envelope.iterations, ['decrypt']);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext),
    );
    const json = new TextDecoder().decode(decrypted);
    return JSON.parse(json) as WorldLedgerV1;
  } catch (err) {
    if (err instanceof SyncError) throw err;
    throw new SyncError(
      'DECRYPT_FAILED',
      'Could not decrypt the cloud snapshot. Check that your passphrase is correct.',
    );
  }
}
