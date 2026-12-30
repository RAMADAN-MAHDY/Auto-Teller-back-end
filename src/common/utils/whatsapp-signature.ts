import { createHmac, timingSafeEqual } from 'crypto';

export type WhatsAppSignatureResult = 'ok' | 'missing_secret' | 'missing_signature' | 'invalid';

/**
 * Verify Meta's `X-Hub-Signature-256` header against the raw request body.
 *
 * Meta signs every webhook POST with HMAC-SHA256 of the exact bytes it sent,
 * using the app secret, and sends the digest as `sha256=<hex>`.
 *
 * - `missing_secret`: WHATSAPP_APP_SECRET is not configured; the caller decides
 *   (this build lets the request through with a warning so old environments keep working).
 * - `missing_signature`: header absent or not in `sha256=<hex>` form.
 * - `invalid`: digest does not match the body.
 */
export function verifyWhatsAppSignature(
  rawBody: Buffer | string | undefined,
  header: string | undefined,
  appSecret: string | undefined,
): WhatsAppSignatureResult {
  if (!appSecret) {
    return 'missing_secret';
  }
  if (!header || !header.startsWith('sha256=')) {
    return 'missing_signature';
  }

  const providedHex = header.slice('sha256='.length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) {
    return 'missing_signature';
  }
  if (!rawBody || rawBody.length === 0) {
    return 'invalid';
  }

  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  const provided = Buffer.from(providedHex, 'hex');
  if (provided.length !== expected.length) {
    return 'invalid';
  }

  return timingSafeEqual(provided, expected) ? 'ok' : 'invalid';
}
