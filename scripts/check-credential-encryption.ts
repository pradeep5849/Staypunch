import {
  decryptProviderCredential,
  encryptProviderCredential,
} from "../lib/s4/credential-vault";

/**
 * Read-only preflight verifying STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY readiness.
 * Never prints, logs, or mutates any secret material.
 */
function main() {
  const raw = process.env.STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY ?? "";
  const trimmed = raw.trim();
  const isProd = process.env.NODE_ENV === "production";

  if (!trimmed) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          configured: false,
          nodeEnv: process.env.NODE_ENV ?? "development",
          diagnostic: isProd
            ? "MISSING_PRODUCTION_ENCRYPTION_KEY"
            : "UNSET_IN_LOCAL_ENV",
          guidance:
            "Configure STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY (>= 32 high-entropy characters, e.g. 64 hex chars / 32 random bytes) in Hostinger runtime environment variables and GitHub staypunch360-production secrets after explicit owner approval.",
        },
        null,
        2,
      ),
    );
    process.exit(isProd ? 1 : 0);
  }

  const lengthOk = trimmed.length >= 32;
  const looksPlaceholder =
    /^(test|demo|changeme|placeholder|example|0{32,}|a{32,})/i.test(trimmed);

  if (!lengthOk || looksPlaceholder) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          configured: true,
          lengthMeetsMinimum: lengthOk,
          rejectedPlaceholder: looksPlaceholder,
          diagnostic: !lengthOk
            ? "KEY_TOO_SHORT_MIN_32_CHARS"
            : "PLACEHOLDER_KEY_REJECTED",
        },
        null,
        2,
      ),
    );
    process.exit(1);
  }

  // Self-test AES-256-GCM envelope encrypt/decrypt round trip using an ephemeral synthetic payload.
  const probeValue = `preflight-${Date.now()}`;
  const envelope = encryptProviderCredential({ probe: probeValue }, trimmed);
  const roundTrip = decryptProviderCredential(envelope, trimmed);
  if (roundTrip.probe !== probeValue) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          configured: true,
          diagnostic: "AES_256_GCM_ROUNDTRIP_FAILED",
        },
        null,
        2,
      ),
    );
    process.exit(1);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        configured: true,
        keyVersion: envelope.keyVersion,
        lengthMeetsMinimum: true,
        aes256GcmSelfTest: "PASS",
        diagnostic: "CREDENTIAL_ENCRYPTION_READY",
      },
      null,
      2,
    ),
  );
}

main();
