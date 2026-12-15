const ENVELOPE_PREFIX = "n97enc:v1:";

function getSubtle(): SubtleCrypto {
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle) {
    return globalThis.crypto.subtle;
  }
  throw new Error("WebCrypto AES-GCM is unavailable in this environment.");
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const subtle = getSubtle();
  const baseKey = await subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations: 60_000,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export function isEncryptedEnvelope(value: string | null | undefined): boolean {
  return Boolean(value && value.startsWith(ENVELOPE_PREFIX));
}

export async function encryptTextWithPassphrase(
  plaintext: string,
  passphrase: string
): Promise<string> {
  const clean = passphrase.trim();
  if (!clean) throw new Error("Room vault passphrase is required.");
  const subtle = getSubtle();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(clean, salt);
  const cipherBuf = await subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plaintext)
  );
  return `${ENVELOPE_PREFIX}${toBase64(salt)}.${toBase64(iv)}.${toBase64(
    new Uint8Array(cipherBuf)
  )}`;
}

export async function decryptTextWithPassphrase(
  envelope: string,
  passphrase: string
): Promise<string | null> {
  if (!isEncryptedEnvelope(envelope)) return envelope;
  const clean = passphrase.trim();
  if (!clean) return null;
  try {
    const parts = envelope.slice(ENVELOPE_PREFIX.length).split(".");
    if (parts.length !== 3) return null;
    const salt = fromBase64(parts[0]);
    const iv = fromBase64(parts[1]);
    const cipher = fromBase64(parts[2]);
    const key = await deriveAesKey(clean, salt);
    const plainBuf = await getSubtle().decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      cipher as BufferSource
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}
