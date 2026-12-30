import { describe, it, expect } from 'vitest';
import { buildCampaignErrorSummary, CampaignErrorGroupRow } from '../../src/modules/campaigns/error-summary';

const at = new Date('2026-12-06T06:00:00.000Z');

const rows: CampaignErrorGroupRow[] = [
  {
    _id: { category: 'OUTSIDE_24H_WINDOW', code: 131047, title: 'Re-engagement message' },
    count: 3,
    latest: { messageId: 'msg-3', phoneNumber: '+201000000003', details: 'more than 24 hours', error: 'Outside the 24-hour reply window.', at },
  },
  {
    _id: { category: 'NUMBER_NOT_ON_WHATSAPP', code: 131026, title: 'Message undeliverable' },
    count: 9,
    latest: { messageId: 'msg-9', phoneNumber: '+201000000009', details: 'recipient has no WhatsApp', error: 'The number is not on WhatsApp.', at },
  },
  {
    _id: { category: null, code: null, title: null },
    count: 1,
    latest: { messageId: 'msg-old', phoneNumber: '+201000000001', error: 'Unknown error', at },
  },
];

describe('buildCampaignErrorSummary', () => {
  it('counts the failed messages and sorts groups by size', () => {
    const summary = buildCampaignErrorSummary('camp-1', 100, rows);

    expect(summary.campaignId).toBe('camp-1');
    expect(summary.total).toBe(100);
    expect(summary.failed).toBe(13);
    expect(summary.byCategory.map((g) => g.category)).toEqual([
      'NUMBER_NOT_ON_WHATSAPP',
      'OUTSIDE_24H_WINDOW',
      'UNKNOWN',
    ]);
    expect(summary.byCategory[0]).toMatchObject({ code: 131026, count: 9 });
  });

  it('keeps the newest example of each category', () => {
    const summary = buildCampaignErrorSummary('camp-1', 100, rows);
    const first = summary.byCategory[0];

    expect(first.latest).toMatchObject({
      messageId: 'msg-9',
      phoneNumber: '+201000000009',
      details: 'recipient has no WhatsApp',
      at,
    });
  });

  it('labels legacy failures without a category as UNKNOWN and drops empty fields', () => {
    const summary = buildCampaignErrorSummary('camp-1', 100, rows);
    const unknown = summary.byCategory.find((g) => g.category === 'UNKNOWN')!;

    expect(unknown.count).toBe(1);
    expect(unknown.code).toBeUndefined();
    expect(unknown.title).toBeUndefined();
    expect(unknown.latest?.details).toBeUndefined();
  });

  it('returns an empty breakdown when nothing failed', () => {
    const summary = buildCampaignErrorSummary('camp-2', 5, []);

    expect(summary).toEqual({ campaignId: 'camp-2', total: 5, failed: 0, byCategory: [] });
  });
});
