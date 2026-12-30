import { NextFunction, Request, Response } from 'express';
import { env } from '../configs/env.config';
import { logger } from '../logger';
import { verifyWhatsAppSignature } from '../common/utils/whatsapp-signature';

type RequestWithRawBody = Request & { rawBody?: Buffer };

let warnedMissingSecret = false;

/**
 * Reject WhatsApp webhook calls that are not signed by Meta.
 *
 * The signature is checked against the raw request body captured by the
 * express.json() `verify` hook in app.ts. When WHATSAPP_APP_SECRET is not set
 * the check is skipped with a one-time warning, so existing deployments that
 * have not configured the secret keep receiving status updates.
 */
export function verifyWhatsAppWebhookSignature(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const result = verifyWhatsAppSignature(
    (req as RequestWithRawBody).rawBody,
    req.headers['x-hub-signature-256'] as string | undefined,
    env.WHATSAPP_APP_SECRET,
  );

  if (result === 'ok') {
    next();
    return;
  }

  if (result === 'missing_secret') {
    if (!warnedMissingSecret) {
      warnedMissingSecret = true;
      logger.warn(
        'WHATSAPP_APP_SECRET is not set: WhatsApp webhook signature verification is DISABLED. Set it to reject forged status callbacks.',
      );
    }
    next();
    return;
  }

  logger.warn(`Rejected WhatsApp webhook callback: ${result === 'missing_signature' ? 'missing or malformed X-Hub-Signature-256' : 'signature does not match the payload'}`);
  res.status(401).json({ success: false, message: 'Invalid webhook signature' });
}
