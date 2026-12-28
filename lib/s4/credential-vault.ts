import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { HttpError } from "../security";

const KEY_VERSION = "v1";
const REDACTED_KEYS = new Set([
  "password",
  "secret",
  "apikey",
  "token",
  "accesstoken",
  "refreshtoken",
  "authorization",
  "clientsecret",
  "privatekey",
  "webhooksecret",
]);

function resolveMasterKey(overrideSecret?: string): Buffer {
  const configured =
    overrideSecret ?? process.env.STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY ?? "";
  if (configured.trim().length >= 32) {
    return Buffer.from(
      hkdfSync(
        "sha256",
        Buffer.from(configured.trim(), "utf8"),
        Buffer.from("staypunch360-s4-credential-salt-v1", "utf8"),
        Buffer.from("staypunch360-provider-credential-aes-256-gcm", "utf8"),
        32,
      ),
    );
  }
  if (process.env.NODE_ENV === "production") {
    throw new HttpError(
      503,
      "Provider credential encryption key is not configured in production",
    );
  }
  // Deterministic non-production test/sandbox derivation (never used when NODE_ENV=production).
  const devSeed =
    process.env.DATABASE_URL?.slice(0, 16) || "staypunch360-dev-sandbox";
  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(devSeed, "utf8"),
      Buffer.from("staypunch360-s4-dev-salt", "utf8"),
      Buffer.from("staypunch360-dev-aes-256-gcm", "utf8"),
      32,
    ),
  );
}

export interface EncryptedCredentialEnvelope {
  encryptedPayload: string;
  encryptionIv: string;
  encryptionTag: string;
  secretFingerprint: string;
  keyVersion: string;
}

export function fingerprintCredentialMaterial(material: string): string {
  return createHash("sha256").update(material, "utf8").digest("hex");
}

export function encryptProviderCredential(
  credentialObject: Record<string, string>,
  overrideSecret?: string,
): EncryptedCredentialEnvelope {
  const canonicalJson = JSON.stringify(
    Object.fromEntries(
      Object.entries(credentialObject)
        .filter(([, v]) => typeof v === "string" && v.trim().length > 0)
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
  );
  if (canonicalJson === "{}") {
    throw new HttpError(
      400,
      "Credential payload must contain at least one field",
    );
  }
  const key = resolveMasterKey(overrideSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(canonicalJson, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return {
    encryptedPayload: ciphertext.toString("base64"),
    encryptionIv: iv.toString("base64"),
    encryptionTag: tag.toString("base64"),
    secretFingerprint: fingerprintCredentialMaterial(canonicalJson),
    keyVersion: KEY_VERSION,
  };
}

export function decryptProviderCredential(
  envelope: {
    encryptedPayload: string;
    encryptionIv: string;
    encryptionTag: string;
  },
  overrideSecret?: string,
): Record<string, string> {
  const key = resolveMasterKey(overrideSecret);
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(envelope.encryptionIv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(envelope.encryptionTag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.encryptedPayload, "base64")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plaintext) as Record<string, string>;
}

/**
 * Strips any sensitive credential keys before persisting webhook/audit payloads.
 */
export function sanitizeExternalPayload(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeExternalPayload(item));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (REDACTED_KEYS.has(normalized)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = sanitizeExternalPayload(val);
      }
    }
    return out;
  }
  return value;
}
