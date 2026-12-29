# Credential Encryption Production Readiness Runbook

## Purpose

StayPunch360 encrypts two classes of sensitive secrets at rest using AES-256-GCM (`lib/s4/credential-vault.ts`, HKDF-SHA256 key derivation):

1. **User TOTP MFA secrets** (`auth_factors.encrypted_secret`)
2. **OTA / Connectivity provider credentials** (`provider_credentials`)

In `NODE_ENV=production`, `lib/s4/credential-vault.ts` fails **closed** (`HTTP 503`) unless `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY` is configured with at least 32 characters of high-entropy key material.

## Current Status

- Production database and all existing features continue operating normally with zero disruption while `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY` is pending owner configuration.
- Configuring `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY` is **blocked pending separate explicit owner approval** (no production secrets are modified automatically).

## Owner-Approved Configuration Steps

1. **Generate a 256-bit (64-character hex) master key locally** (never paste in chat, git, or PR logs):
   ```bash
   openssl rand -hex 32
   ```
2. **Store the key in BOTH secret stores** (exact identical value):
   - **Hostinger Production Runtime Environment** (Node.js app environment variables for StayPunch360):
     - Variable name: `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY`
     - Value: `<generated 64-char hex secret>`
   - **GitHub Environment Secrets** (`staypunch360-production`, if verification workflows require it):
     - Secret name: `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY`
3. **Store an offline recovery backup** in the organization's password manager/vault. Losing this key prevents decrypting existing `auth_factors` and `provider_credentials` rows (users would need to use recovery codes or re-enroll TOTP; OTA credentials would need re-entry).
4. **Verify readiness** (read-only, secret-free output):
   ```bash
   NODE_ENV=production npx tsx scripts/check-credential-encryption.ts
   ```
   Expected output:
   ```json
   {
     "ok": true,
     "configured": true,
     "keyVersion": "v1",
     "lengthMeetsMinimum": true,
     "aes256GcmSelfTest": "PASS",
     "diagnostic": "CREDENTIAL_ENCRYPTION_READY"
   }
   ```
5. **Key Rotation Policy**:
   - All ciphertexts record `key_version = "v1"`. Future rotations must add `v2` dual-read decryption before retiring `v1`.
