/**
 * Campaign failure breakdown.
 *
 * The per-message log already carries errorCode / errorTitle / errorDetails /
 * errorCategory. This turns the failed messages of one campaign into a small
 * summary the dashboard can render: how many failed and why, grouped by
 * category, with the newest example of each.
 */

export interface CampaignErrorExample {
  messageId: string;
  phoneNumber: string;
  details?: string;
  error?: string;
  at?: Date;
}

export interface CampaignErrorGroup {
  category: string;
  code?: number;
  title?: string;
  count: number;
  latest?: CampaignErrorExample;
}

export interface CampaignErrorSummaryDto {
  campaignId: string;
  total: number;
  failed: number;
  byCategory: CampaignErrorGroup[];
}

/** Shape returned by the Mongo aggregation in MessageRepository.getErrorGroups. */
export interface CampaignErrorGroupRow {
  _id: {
    category?: string | null;
    code?: number | null;
    title?: string | null;
  };
  count: number;
  latest?: {
    messageId?: unknown;
    phoneNumber?: string;
    details?: string;
    error?: string;
    at?: Date;
  };
}

const UNKNOWN_CATEGORY = 'UNKNOWN';

export function buildCampaignErrorSummary(
  campaignId: string,
  total: number,
  rows: CampaignErrorGroupRow[],
): CampaignErrorSummaryDto {
  const byCategory = (rows || []).map((row) => {
    const group: CampaignErrorGroup = {
      category: row._id?.category || UNKNOWN_CATEGORY,
      count: row.count,
    };
    if (row._id?.code !== undefined && row._id?.code !== null) {
      group.code = row._id.code;
    }
    if (row._id?.title) {
      group.title = row._id.title;
    }
    if (row.latest) {
      group.latest = {
        messageId: row.latest.messageId ? String(row.latest.messageId) : '',
        phoneNumber: row.latest.phoneNumber || '',
        ...(row.latest.details ? { details: row.latest.details } : {}),
        ...(row.latest.error ? { error: row.latest.error } : {}),
        ...(row.latest.at ? { at: row.latest.at } : {}),
      };
    }
    return group;
  });

  // biggest reason first, then alphabetical so the output is stable
  byCategory.sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));

  const failed = byCategory.reduce((sum, group) => sum + group.count, 0);

  return { campaignId, total, failed, byCategory };
}
