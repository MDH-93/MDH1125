/**
 * Field-level AES-256-GCM Encryption & Masking Utilities for PII Isolation
 */

const WORKSPACE_SALT = 'sejong-dajeong-civic-pii-v1';

async function deriveAesKey(uid: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(`${uid}:${WORKSPACE_SALT}`),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(WORKSPACE_SALT),
      iterations: 10000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function encryptField(plaintext: string, uid: string): Promise<string> {
  const trimmed = plaintext.trim();
  if (!trimmed) return '';
  const key = await deriveAesKey(uid);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(trimmed);
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const combined = new Uint8Array(iv.length + cipherBuffer.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipherBuffer), iv.length);
  return `enc_v1:${toBase64(combined)}`;
}

export async function decryptField(ciphertext: string, uid: string): Promise<string> {
  if (!ciphertext) return '';
  if (!ciphertext.startsWith('enc_v1:')) return ciphertext;
  try {
    const key = await deriveAesKey(uid);
    const raw = fromBase64(ciphertext.slice('enc_v1:'.length));
    const iv = raw.slice(0, 12);
    const data = raw.slice(12);
    const plainBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return new TextDecoder().decode(plainBuffer);
  } catch {
    return '[복호화 권한 또는 키 불일치]';
  }
}

export async function computeDedupKey(name: string, birthDate: string): Promise<string> {
  const normalized = `${name.trim().replace(/\s+/g, '')}::${birthDate.trim()}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return hex.slice(0, 24);
}

export function maskPhone(phone: string): string {
  const clean = phone.trim();
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}-****-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-***-${digits.slice(6)}`;
  }
  return clean.slice(0, 3) + '****' + clean.slice(-2);
}

export function maskAddress(address: string): string {
  const clean = address.trim();
  if (!clean) return '';
  const parts = clean.split(/\s+/);
  if (parts.length <= 2) return `${parts[0]} ***`;
  return `${parts.slice(0, 2).join(' ')} *** (${parts.length}어절)`;
}

export function maskBankAccount(account: string): string {
  const clean = account.trim();
  if (!clean) return '';
  if (clean.length <= 5) return '****';
  return `${clean.slice(0, 3)}-****-**-${clean.slice(-2)}`;
}
