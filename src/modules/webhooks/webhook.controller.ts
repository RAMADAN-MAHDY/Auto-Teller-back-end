import { Request, Response } from 'express';
import Container, { Service } from 'typedi';
import { CampaignWebSocketService } from '../../websocket/campaign-websocket.service';
import { MessageRepository } from '../messages/message.repository';
import { CampaignRepository } from '../campaigns/campaign.repository';
import { MessageStatus, ChatMessageStatus } from '../../common/constants';
import { logger } from '../../logger';
import { TemplateService } from '../templates/template.service';
import { TemplateRepository } from '../templates/template.repository';
import { env } from '../../configs/env.config';
import { ChatMessageService } from '../chat-messages/chat-message.service';
import { ConversationService } from '../conversations/conversation.service';
import { ChatMessageType } from '../../common/constants';
import { ChatMessageRepository } from '../chat-messages/chat-message.repository';
import { WhatsAppErrorInfo, buildWhatsAppErrorInfo } from '../../common/whatsapp-errors';
@Service()
export class WebhookController {
  private readonly messageRepository = Container.get(MessageRepository);
  private readonly campaignRepository = Container.get(CampaignRepository);
  private readonly campaignWebSocketService = Container.get(CampaignWebSocketService);
  private readonly conversationService = Container.get(ConversationService);
  private readonly chatMessageService = Container.get(ChatMessageService);
  private readonly chatMessageRepository = Container.get(ChatMessageRepository);

  /**
   * GET verification endpoint for Meta Cloud API webhook setup.
   */
  verify = async (req: Request, res: Response): Promise<void> => {
    const mode = req.query['hub.mode'] || req.query.hub_mode;
    const token = req.query['hub.verify_token'] || req.query.hub_verify_token;
    const challenge = req.query['hub.challenge'] || req.query.hub_challenge;

    if (mode === 'subscribe' && token === env.WHATSAPP_WEBHOOK_VERIFY_TOKEN) {
      logger.info('✅ Webhook verified successfully by Meta');
      res.status(200).send(challenge);
    } else {
      logger.warn('❌ Webhook verification failed. Token mismatch.');
      res.status(403).send('Forbidden');
    }
  };

  /**
   * POST callback endpoint where Meta sends real-time message status updates.
   */
  handleCallback = async (req: Request, res: Response): Promise<void> => {
    try {
      const body = req.body;
      logger.info('Incoming WhatsApp webhook callback payload from Meta.', {
        payload: body,
      });
      logger.debug('Incoming WhatsApp webhook callback received safely.', {
        object: body?.object,
        entryCount: Array.isArray(body?.entry) ? body.entry.length : 0,
      });

      // Validate WhatsApp event structure
      if (body.object === 'whatsapp_business_account') {
        const entries = body.entry || [];
        for (const entry of entries) {
          const changes = entry.changes || [];
          for (const change of changes) {
            if (change.field === 'messages') {
              const value = change.value;
              const messages = value?.messages || [];

              for (const messageObj of messages) {
                const from = messageObj?.from;
                const text = messageObj?.text?.body || '';
                const id = messageObj?.id;
                const timestamp = messageObj?.timestamp;
                const phoneNumber = messageObj?.from ? `+${String(messageObj.from)}` : '';
                const metadata = messageObj?.metadata || {};
                const whatsappPhoneNumberId = metadata.phone_number_id || env.WHATSAPP_PHONE_NUMBER_ID;

                if (!from || !id || !phoneNumber) {
                  logger.warn('Inbound WhatsApp message webhook omitted required message metadata.', { id, from, phoneNumber });
                  continue;
                }

                try {
                  const lookups = this.buildPhoneLookupCandidates(phoneNumber);
                  let conversation = null;

                  for (const lookupPhone of lookups) {
                    const candidate = await this.conversationService.findOrCreateByPhone(lookupPhone, whatsappPhoneNumberId);
                    if (candidate) {
                      conversation = candidate;
                      break;
                    }
                  }

                  if (!conversation) {
                    logger.warn(`No customer conversation created for inbound message from ${phoneNumber}.`);
                    continue;
                  }

                  const customerId = conversation.customerId?.toString();
                  const chatMessage = await this.chatMessageService.saveInbound(
                    conversation.id,
                    customerId,
                    id,
                    phoneNumber,
                    text,
                    ChatMessageType.TEXT,
                  );

                  await this.conversationService.updateInboundMeta(
                    conversation,
                    text,
                    timestamp ? new Date(Number(timestamp) * 1000) : new Date(),
                  );

                  logger.info(`Saved inbound WhatsApp chat message ${id} and linked it to conversation ${conversation.id}.`, { chatMessageId: chatMessage?.id });
                } catch (error) {
                  logger.error('Unable to process inbound WhatsApp chat message event.', error);
                }
              }

              const statuses = value?.statuses || [];

              for (const statusObj of statuses) {
                const whatsappMessageId = statusObj.id;
                const statusStr = statusObj.status; // 'sent', 'delivered', 'read', 'failed'
                logger.info(`Processing status update event for WhatsApp Message ID: ${whatsappMessageId}, Status: ${statusStr}`);
                
                // Map WhatsApp status to MessageStatus enum
                let targetStatus: MessageStatus | undefined;
                if (statusStr === 'sent') targetStatus = MessageStatus.SENT;
                else if (statusStr === 'delivered') targetStatus = MessageStatus.DELIVERED;
                else if (statusStr === 'read') targetStatus = MessageStatus.READ;
                else if (statusStr === 'failed') targetStatus = MessageStatus.FAILED;

                if (targetStatus && whatsappMessageId) {
                  const errorInfo = targetStatus === MessageStatus.FAILED && statusObj.errors?.[0]
                    ? buildWhatsAppErrorInfo(statusObj.errors[0])
                    : undefined;
                  const outboundChat = await this.chatMessageRepository.findByWhatsAppId(whatsappMessageId);
                  if (outboundChat) {
                    await this.updateChatMessageStatus(whatsappMessageId, targetStatus, errorInfo);
                  } else {
                    await this.updateMessageAndCampaignStats(whatsappMessageId, targetStatus, errorInfo);
                  }
                } else {
                  logger.info(`Ignored status update: targetStatus or whatsappMessageId is empty/invalid. targetStatus: ${targetStatus}, ID: ${whatsappMessageId}`);
                }
              }
            } else if (change.field === 'message_templates') {
              const value = change.value;
              const eventType = value?.event;
              const templateId = value?.message_template_id;
              const templateName = value?.message_template_name;

              logger.info(`Received template webhook event: ${eventType} for template ${templateName} (${templateId})`);

              if (templateId) {
                const templateService = Container.get(TemplateService);
                if (eventType === 'APPROVED') {
                  await templateService.syncSingleMetaTemplate(String(templateId));
                } else if (eventType === 'REJECTED' || eventType === 'DELETED') {
                  const templateRepository = Container.get(TemplateRepository);
                  await templateRepository.findOneAndDelete({ name: templateName, isMeta: true });
                  logger.info(`Deleted rejected/deleted template ${templateName} from local DB.`);
                }
              }
            }
          }
        }
      } else {
        logger.info(`Webhook callback payload object is not 'whatsapp_business_account': ${body.object}`);
      }

      // Always return 200 OK to Meta to acknowledge receipt
      res.status(200).send('EVENT_RECEIVED');
    } catch (error) {
      logger.error('Error handling webhook callback:', error);
      res.status(500).send('Internal Server Error');
    }
  };

  private buildPhoneLookupCandidates(phoneNumber: string): string[] {
    const raw = String(phoneNumber || '').trim();
    const digits = raw.replace(/\D/g, '');
    const candidates = new Set<string>();

    candidates.add(raw);
    candidates.add(digits);
    candidates.add(raw.startsWith('+') ? digits : `+${digits}`);

    if (raw.startsWith('+') && digits.startsWith('2')) {
      candidates.add(digits.slice(1));
    }

    if (!raw.startsWith('+') && digits.startsWith('2')) {
      candidates.add(`+${digits}`);
      candidates.add(digits.slice(1));
    }

    return Array.from(candidates);
  }

  private async updateChatMessageStatus(
    whatsappMessageId: string,
    status: MessageStatus,
    errorInfo?: WhatsAppErrorInfo,
  ): Promise<void> {
    const chatMessage = await this.chatMessageRepository.findByWhatsAppId(whatsappMessageId);
    if (!chatMessage) {
      logger.info(`Webhook status update ignored: WhatsApp chat message ID ${whatsappMessageId} not in local chat database.`);
      return;
    }

    const targetChatStatus = this.mapToChatMessageStatus(status);
    if (!targetChatStatus) {
      logger.info(`Unsupported chat status mapping for WhatsApp message ID ${whatsappMessageId}: ${status}`);
      return;
    }

    if (chatMessage.status === targetChatStatus) {
      logger.info(`Chat message status is already ${targetChatStatus} for ID ${chatMessage.id}. No update needed.`);
      return;
    }

    const errorData: any = {};
    if (targetChatStatus === ChatMessageStatus.FAILED && errorInfo) {
      errorData.error = errorInfo.reason;
      errorData.errorCode = errorInfo.code;
      errorData.errorTitle = errorInfo.title;
      errorData.errorDetails = errorInfo.details;
      errorData.errorCategory = errorInfo.category;
    }

    await this.chatMessageRepository.updateById(chatMessage.id, {
      status: targetChatStatus,
      ...errorData,
    });

    logger.info(`Chat message ${chatMessage.id} status updated to ${targetChatStatus} via webhook.`);
  }

  private mapToChatMessageStatus(status: MessageStatus): ChatMessageStatus | undefined {
    if (status === MessageStatus.SENT) return ChatMessageStatus.SENT;
    if (status === MessageStatus.DELIVERED) return ChatMessageStatus.DELIVERED;
    if (status === MessageStatus.READ) return ChatMessageStatus.READ;
    if (status === MessageStatus.FAILED) return ChatMessageStatus.FAILED;
    return undefined;
  }

  private async updateMessageAndCampaignStats(
    whatsappMessageId: string,
    status: MessageStatus,
    errorInfo?: WhatsAppErrorInfo,
  ): Promise<void> {
    const message = await this.messageRepository.findByWhatsAppId(whatsappMessageId);
    if (!message) {
      logger.info(`Webhook status update ignored: WhatsApp message ID ${whatsappMessageId} not in local database.`);
      return;
    }

    // Only update if the status is a progression or different
    if (message.status === status) {
      logger.info(`Message status is already ${status} for ID ${message.id}. No update needed.`);
      return;
    }

    const additionalData: any = {};
    if (status === MessageStatus.DELIVERED) {
      additionalData.deliveredAt = new Date();
    } else if (status === MessageStatus.READ) {
      additionalData.readAt = new Date();
      // Ensure deliveredAt is also populated if read arrived first/fast
      if (!message.deliveredAt) {
        additionalData.deliveredAt = new Date();
      }
    } else if (status === MessageStatus.FAILED && errorInfo) {
      additionalData.error = errorInfo.reason;
      additionalData.errorCode = errorInfo.code;
      additionalData.errorTitle = errorInfo.title;
      additionalData.errorDetails = errorInfo.details;
      additionalData.errorCategory = errorInfo.category;
    }

    // Update Message log
    await this.messageRepository.updateById(message.id, {
      status,
      ...additionalData,
    });
    
    logger.info(`Message ${message.id} status updated to ${status} via webhook.`);

    // Recalculate and update Campaign statistics
    const campaignId = message.campaignId.toString();
    const campaign = await this.campaignRepository.findById(campaignId);
    if (campaign) {
      const stats = await this.messageRepository.getCampaignStats(campaignId);
      await this.campaignRepository.updateById(campaignId, {
        stats: {
          total: campaign.stats?.total || 0,
          ...stats,
        },
      });
      logger.info(`Recalculated campaign ${campaignId} stats: ${JSON.stringify(stats)}`);
      // Emit WebSocket updates for the specific message and campaign stats
      this.campaignWebSocketService.sendMessageUpdate(campaignId, {
        id: message.id,
        status,
        deliveredAt: additionalData.deliveredAt,
        readAt: additionalData.readAt,
        error: additionalData.error,
        errorCode: additionalData.errorCode,
        errorCategory: additionalData.errorCategory,
      });
      this.campaignWebSocketService.sendCampaignStats({
        campaignId,
        title: campaign.title,
        status: campaign.status,
        totalCustomers: campaign.stats?.total || 0,
        processedCustomers: (stats[MessageStatus.SENT] || 0) + (stats[MessageStatus.DELIVERED] || 0) + (stats[MessageStatus.READ] || 0) + (stats[MessageStatus.FAILED] || 0),
        sentMessages: stats[MessageStatus.SENT] || 0,
        deliveredMessages: stats[MessageStatus.DELIVERED] || 0,
        readMessages: stats[MessageStatus.READ] || 0,
        failedMessages: stats[MessageStatus.FAILED] || 0,
      });
    }
  }
}

