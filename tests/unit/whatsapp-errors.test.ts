import { describe, it, expect } from 'vitest';
import { buildWhatsAppErrorInfo } from '../../src/common/whatsapp-errors';

/**
 * Realistic Meta Cloud API error bodies (shape taken from the Graph API docs):
 *   { message, type, code, error_data: { messaging_product, details }, fbtrace_id }
 */
const metaError = (code: number, message: string, details?: string, type = 'OAuthException') => ({
  message,
  type,
  code,
  error_data: details ? { messaging_product: 'whatsapp', details } : undefined,
  fbtrace_id: 'AbCdEf123',
});

describe('buildWhatsAppErrorInfo — required Meta codes', () => {
  it('131026 → number not on WhatsApp', () => {
    const info = buildWhatsAppErrorInfo(
      metaError(
        131026,
        'Message undeliverable',
        'Message failed to send because more than 24 hours have passed since the customer last replied to this number.',
      ),
    );

    expect(info.code).toBe(131026);
    expect(info.category).toBe('NUMBER_NOT_ON_WHATSAPP');
    expect(info.title).toBe('OAuthException');
    expect(info.details).toContain('more than 24 hours');
    expect(info.reason).toMatch(/not on WhatsApp/i);
  });

  it('131047 → outside the 24 hour window', () => {
    const info = buildWhatsAppErrorInfo(
      metaError(131047, 'Re-engagement message', 'Message failed to send because more than 24 hours have passed since the customer last replied.'),
    );

    expect(info.code).toBe(131047);
    expect(info.category).toBe('OUTSIDE_24H_WINDOW');
    expect(info.reason).toMatch(/24-hour/i);
    expect(info.details).toContain('24 hours');
  });

  it('190 → token invalid or expired', () => {
    const info = buildWhatsAppErrorInfo(
      metaError(190, 'Invalid OAuth access token - Cannot parse access token', undefined, 'OAuthException'),
    );

    expect(info.code).toBe(190);
    expect(info.category).toBe('TOKEN_OR_PERMISSION');
    expect(info.reason).toMatch(/token/i);
  });

  it('100 → invalid parameter / token problem', () => {
    const info = buildWhatsAppErrorInfo(
      metaError(100, 'Invalid parameter', 'Unsupported request - recipient_type must be individual', 'GraphMethodException'),
    );

    expect(info.code).toBe(100);
    expect(info.category).toBe('TOKEN_OR_PERMISSION');
    expect(info.title).toBe('GraphMethodException');
    expect(info.details).toContain('recipient_type');
  });

  it('130429 → rate limit', () => {
    const info = buildWhatsAppErrorInfo(
      metaError(130429, 'Rate limit hit', 'Too many messages sent per second', 'LimitException'),
    );

    expect(info.code).toBe(130429);
    expect(info.category).toBe('RATE_LIMIT');
    expect(info.reason).toMatch(/rate limit/i);
  });
});

describe('buildWhatsAppErrorInfo — fallbacks', () => {
  it('unknown Meta code falls back to UNKNOWN but keeps code/title/details', () => {
    const info = buildWhatsAppErrorInfo(metaError(999999, 'Something odd', 'Meta said no'));

    expect(info.code).toBe(999999);
    expect(info.category).toBe('UNKNOWN');
    expect(info.title).toBe('OAuthException');
    expect(info.details).toBe('Meta said no');
    expect(info.reason).toBe('Meta said no');
  });

  it('no response from Meta (network failure) → NETWORK', () => {
    const info = buildWhatsAppErrorInfo(undefined, 'connect ECONNREFUSED 157.240.1.1:443');

    expect(info.code).toBeUndefined();
    expect(info.category).toBe('NETWORK');
    expect(info.details).toBe('connect ECONNREFUSED 157.240.1.1:443');
  });

  it('HTTP error without a Meta error body → UNKNOWN with the fallback message', () => {
    const info = buildWhatsAppErrorInfo(undefined, 'Request failed with status code 502', 502);

    expect(info.category).toBe('UNKNOWN');
    expect(info.reason).toBe('Request failed with status code 502');
  });

  it('known template code 132001 → TEMPLATE', () => {
    const info = buildWhatsAppErrorInfo(metaError(132001, 'Template does not exist'));

    expect(info.category).toBe('TEMPLATE');
    expect(info.code).toBe(132001);
  });
});
