import { describe, it, expect, vi } from 'vitest';
import { ConversationService } from '../../src/modules/conversations/conversation.service';

const conversation = {
  id: 'conv-1',
  customerId: 'cust-1',
  phoneNumber: '+201000000001',
  lastInboundAt: new Date(),
};

const metaFailure = {
  status: 'failed' as const,
  whatsappMessageId: '',
  error: 'The number is not on WhatsApp or cannot receive this message (undeliverable).',
  errorInfo: {
    code: 131026,
    title: 'Message undeliverable',
    details: 'Message failed to send because the recipient does not have a WhatsApp account.',
    category: 'NUMBER_NOT_ON_WHATSAPP' as const,
    reason: 'The number is not on WhatsApp or cannot receive this message (undeliverable).',
  },
};

function buildService(overrides: { sendResult?: any; sendThrows?: Error } = {}) {
  const conversationRepository = {
    findById: vi.fn(async () => conversation),
    updateById: vi.fn(async () => conversation),
  };
  const chatMessageRepository = {
    create: vi.fn(async (doc: any) => ({ id: 'chat-msg-1', createdAt: new Date(), ...doc })),
  };
  const whatsAppProvider = {
    sendTextMessage: vi.fn(async () => {
      if (overrides.sendThrows) throw overrides.sendThrows;
      return overrides.sendResult ?? metaFailure;
    }),
  };

  const service = new ConversationService(
    conversationRepository as any,
    {} as any,
    chatMessageRepository as any,
    {} as any,
    whatsAppProvider as any,
  );

  return { service, conversationRepository, chatMessageRepository, whatsAppProvider };
}

describe('ConversationService.reply — failed send', () => {
  it('stores the failed attempt with the structured WhatsApp error fields', async () => {
    const { service, chatMessageRepository } = buildService();

    await expect(service.reply('conv-1', 'مرحبا', 'user-1')).rejects.toThrow(/code 131026/);

    expect(chatMessageRepository.create).toHaveBeenCalledTimes(1);
    const stored = chatMessageRepository.create.mock.calls[0][0];
    expect(stored).toMatchObject({
      conversationId: 'conv-1',
      customerId: 'cust-1',
      direction: 'OUTBOUND',
      type: 'text',
      text: 'مرحبا',
      status: 'FAILED',
      error: metaFailure.error,
      errorCode: 131026,
      errorTitle: 'Message undeliverable',
      errorDetails: 'Message failed to send because the recipient does not have a WhatsApp account.',
      errorCategory: 'NUMBER_NOT_ON_WHATSAPP',
    });
  });

  it('keeps the response the frontend already knows (same message and code suffix)', async () => {
    const { service } = buildService();

    await expect(service.reply('conv-1', 'hi', 'user-1')).rejects.toThrow(
      'The number is not on WhatsApp or cannot receive this message (undeliverable). (code 131026)',
    );
  });

  it('still throws the send error when recording the failed attempt breaks', async () => {
    const { service, chatMessageRepository } = buildService();
    chatMessageRepository.create.mockRejectedValueOnce(new Error('mongo down'));

    await expect(service.reply('conv-1', 'hi', 'user-1')).rejects.toThrow(/code 131026/);
  });

  it('only writes the normal PENDING row when the message is sent', async () => {
    const { service, chatMessageRepository } = buildService({
      sendResult: { status: 'success', whatsappMessageId: 'wamid.OK1' },
    });

    const reply = await service.reply('conv-1', 'hi', 'user-1');

    expect(reply.whatsappMessageId).toBe('wamid.OK1');
    expect(chatMessageRepository.create).toHaveBeenCalledTimes(1);
    expect(chatMessageRepository.create.mock.calls[0][0].status).toBe('PENDING');
  });
});
