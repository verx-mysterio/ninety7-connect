import crypto from "node:crypto";

export function generateSecureCode(byteLength = 18): string {
  return crypto.randomBytes(byteLength).toString("base64url");
}

export function generateShortCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(8);
  let code = "";
  for (let i = 0; i < 8; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}
