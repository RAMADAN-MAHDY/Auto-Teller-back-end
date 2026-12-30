import { describe, it, expect } from 'vitest';
import { createHmac } from 'crypto';
import { verifyWhatsAppSignature } from '../../src/common/utils/whatsapp-signature';

const SECRET = 'app-secret-for-tests';
const BODY = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [] }));

const sign = (body: Buffer, secret = SECRET) =>
  'sha256=' + createHmac('sha256', secret).update(body).digest('hex');

describe('verifyWhatsAppSignature', () => {
  it('accepts a body signed with the app secret', () => {
    expect(verifyWhatsAppSignature(BODY, sign(BODY), SECRET)).toBe('ok');
  });

  it('rejects a body signed with a different secret', () => {
    expect(verifyWhatsAppSignature(BODY, sign(BODY, 'wrong-secret'), SECRET)).toBe('invalid');
  });

  it('rejects a tampered body', () => {
    const header = sign(BODY);
    const tampered = Buffer.from(BODY.toString().replace('[]', '[{"x":1}]'));
    expect(verifyWhatsAppSignature(tampered, header, SECRET)).toBe('invalid');
  });

  it('rejects a missing header', () => {
    expect(verifyWhatsAppSignature(BODY, undefined, SECRET)).toBe('missing_signature');
  });

  it('rejects a header without the sha256= prefix', () => {
    const bare = sign(BODY).slice('sha256='.length);
    expect(verifyWhatsAppSignature(BODY, bare, SECRET)).toBe('missing_signature');
  });

  it('rejects a header that is not a hex digest', () => {
    expect(verifyWhatsAppSignature(BODY, 'sha256=not-a-digest', SECRET)).toBe('missing_signature');
  });

  it('rejects an empty body', () => {
    expect(verifyWhatsAppSignature(Buffer.alloc(0), sign(Buffer.alloc(0)), SECRET)).toBe('invalid');
  });

  it('reports missing_secret when no app secret is configured', () => {
    expect(verifyWhatsAppSignature(BODY, sign(BODY), '')).toBe('missing_secret');
    expect(verifyWhatsAppSignature(BODY, sign(BODY), undefined)).toBe('missing_secret');
  });

  it('accepts an uppercase digest (Meta sends lowercase, but hex case is not meaningful)', () => {
    const header = sign(BODY).toUpperCase().replace('SHA256=', 'sha256=');
    expect(verifyWhatsAppSignature(BODY, header, SECRET)).toBe('ok');
  });
});
