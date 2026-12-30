import { Service } from 'typedi';
import { BaseRepository } from '../../database/base.repository';
import { MessageModel, IMessage } from './message.model';
import { MessageStatus } from '../../common/constants';
import { IPaginatedResult, IPaginationQuery } from '../../common/interfaces';
import { FilterQuery, Types } from 'mongoose';
import { CampaignErrorGroupRow } from '../campaigns/error-summary';

@Service()
export class MessageRepository extends BaseRepository<IMessage> {
  constructor() {
    super(MessageModel);
  }

  async findByCustomerId(customerId: string): Promise<IMessage[]> {
    return this.model.find({ customerId }).sort({ createdAt: 1 }).exec();
  }

  /**
   * Find messages by campaign with pagination.
   */
  async findByCampaign(
    campaignId: string,
    pagination: IPaginationQuery,
    statusFilter?: MessageStatus,
  ): Promise<IPaginatedResult<IMessage>> {
    const filter: FilterQuery<IMessage> = { campaignId };
    if (statusFilter) {
      filter.status = statusFilter;
    }
    return this.findPaginated(filter, pagination);
  }

  /**
   * Update message status by WhatsApp message ID.
   */
  async updateStatusByWhatsAppId(
    whatsappMessageId: string,
    status: MessageStatus,
    additionalData: Partial<IMessage> = {},
  ): Promise<IMessage | null> {
    return this.model
      .findOneAndUpdate(
        { whatsappMessageId },
        { status, ...additionalData },
        { new: true },
      )
      .exec();
  }

  /**
   * Get aggregated stats for a campaign.
   */
  async getCampaignStats(
    campaignId: string,
  ): Promise<Record<MessageStatus, number>> {
    const results = await this.model
      .aggregate([
        { $match: { campaignId: new (require('mongoose').Types.ObjectId)(campaignId) } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ])
      .exec();

    const stats: Record<string, number> = {
      [MessageStatus.PENDING]: 0,
      [MessageStatus.SENT]: 0,
      [MessageStatus.DELIVERED]: 0,
      [MessageStatus.READ]: 0,
      [MessageStatus.FAILED]: 0,
    };

    for (const result of results) {
      stats[result._id] = result.count;
    }

    return stats as Record<MessageStatus, number>;
  }

  /**
   * Failed messages of a campaign grouped by WhatsApp error category, newest
   * example of each group included.
   */
  async getErrorGroups(
    campaignId: string,
  ): Promise<{ total: number; rows: CampaignErrorGroupRow[] }> {
    const campaignObjectId = new Types.ObjectId(campaignId);

    const [total, rows] = await Promise.all([
      this.model.countDocuments({ campaignId: campaignObjectId }).exec(),
      this.model
        .aggregate<CampaignErrorGroupRow>([
          { $match: { campaignId: campaignObjectId, status: MessageStatus.FAILED } },
          { $sort: { createdAt: -1 } },
          {
            $group: {
              _id: {
                category: '$errorCategory',
                code: '$errorCode',
                title: '$errorTitle',
              },
              count: { $sum: 1 },
              latest: {
                $first: {
                  messageId: '$_id',
                  phoneNumber: '$phoneNumber',
                  details: '$errorDetails',
                  error: '$error',
                  at: '$createdAt',
                },
              },
            },
          },
          { $sort: { count: -1 } },
        ])
        .exec(),
    ]);

    return { total, rows };
  }

  /**
   * Bulk create message logs for a campaign.
   */
  async bulkCreate(messages: Partial<IMessage>[]): Promise<IMessage[]> {
    return this.model.insertMany(messages) as unknown as IMessage[];
  }

  /**
   * Delete all messages belonging to a campaign.
   */
  async deleteByCampaignId(campaignId: string): Promise<void> {
    await this.model.deleteMany({ campaignId: new Types.ObjectId(campaignId) }).exec();
  }

  /**
   * Find message by WhatsApp message ID.
   */
  async findByWhatsAppId(whatsappMessageId: string): Promise<IMessage | null> {
    return this.model.findOne({ whatsappMessageId }).exec();
  }
}
