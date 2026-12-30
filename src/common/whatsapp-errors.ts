export type WhatsAppErrorCategory =
  | 'NUMBER_NOT_ON_WHATSAPP'
  | 'OUTSIDE_24H_WINDOW'
  | 'TOKEN_OR_PERMISSION'
  | 'RATE_LIMIT'
  | 'TEMPLATE'
  | 'RECIPIENT'
  | 'META_SYSTEM'
  | 'NETWORK'
  | 'UNKNOWN';

export interface WhatsAppErrorInfo {
  code?: number;
  title?: string;
  details?: string;
  category: WhatsAppErrorCategory;
  /** Clear, human readable reason */
  reason: string;
}

const KNOWN: Record<number, { category: WhatsAppErrorCategory; reason: string }> = {
  131026: { category: 'NUMBER_NOT_ON_WHATSAPP', reason: 'The number is not on WhatsApp or cannot receive this message (undeliverable).' },
  131047: { category: 'OUTSIDE_24H_WINDOW', reason: 'Outside the 24-hour reply window. Send an approved template instead.' },
  131049: { category: 'RECIPIENT', reason: 'Meta did not deliver this message to preserve a healthy ecosystem engagement.' },
  131050: { category: 'RECIPIENT', reason: 'The user opted out of marketing messages from this business.' },
  131051: { category: 'RECIPIENT', reason: 'Unsupported message type.' },
  131056: { category: 'RATE_LIMIT', reason: 'Too many messages sent to the same number in a short time. Try again later.' },
  130429: { category: 'RATE_LIMIT', reason: 'Rate limit reached (too many messages per second). Try again later.' },
  131048: { category: 'RATE_LIMIT', reason: 'Spam rate limit reached for this business number.' },
  131042: { category: 'TOKEN_OR_PERMISSION', reason: 'Business payment issue on the WhatsApp account (check the payment method).' },
  190: { category: 'TOKEN_OR_PERMISSION', reason: 'Access token is invalid or expired. Generate a new token.' },
  100: { category: 'TOKEN_OR_PERMISSION', reason: 'Invalid parameter or token problem in the request to Meta.' },
  10: { category: 'TOKEN_OR_PERMISSION', reason: 'Missing permission for this WhatsApp number or app.' },
  200: { category: 'TOKEN_OR_PERMISSION', reason: 'Missing permission for this WhatsApp number or app.' },
  132000: { category: 'TEMPLATE', reason: 'Template variables count does not match the template.' },
  132001: { category: 'TEMPLATE', reason: 'Template does not exist or is not approved for this language.' },
  132005: { category: 'TEMPLATE', reason: 'Translated template text is too long.' },
  132007: { category: 'TEMPLATE', reason: 'Template content violates a WhatsApp policy.' },
  132012: { category: 'TEMPLATE', reason: 'Template parameter format does not match the template.' },
  132015: { category: 'TEMPLATE', reason: 'Template is paused due to low quality.' },
  132016: { category: 'TEMPLATE', reason: 'Template is disabled due to low quality.' },
  130472: { category: 'RECIPIENT', reason: 'The recipient number is part of a Meta experiment and cannot receive this message.' },
  131000: { category: 'META_SYSTEM', reason: 'Something went wrong on Meta side. Try again later.' },
  131005: { category: 'TOKEN_OR_PERMISSION', reason: 'Access denied: permission missing for this call.' },
  131008: { category: 'META_SYSTEM', reason: 'A required parameter is missing in the request.' },
  131009: { category: 'META_SYSTEM', reason: 'A parameter value is not valid.' },
  131016: { category: 'META_SYSTEM', reason: 'Meta service is temporarily unavailable. Try again later.' },
  131021: { category: 'RECIPIENT', reason: 'Sender and recipient number cannot be the same.' },
  131030: { category: 'RECIPIENT', reason: 'Recipient number is not in the allowed list (test number restriction).' },
  131031: { category: 'TOKEN_OR_PERMISSION', reason: 'The business WhatsApp account is locked or restricted.' },
  131045: { category: 'TOKEN_OR_PERMISSION', reason: 'Sender phone number is not registered or its certificate is invalid.' },
  133010: { category: 'TOKEN_OR_PERMISSION', reason: 'Sender phone number is not registered on WhatsApp Cloud API.' },
  1: { category: 'META_SYSTEM', reason: 'Unknown Meta API error. Try again later.' },
  2: { category: 'META_SYSTEM', reason: 'Meta service is temporarily down. Try again later.' },
};

/**
 * Convert the error object returned by the WhatsApp Cloud API (send response
 * `error` or status webhook `errors[0]`) into a stored, structured error.
 * Falls back to the plain message when no code is available (e.g. network failure).
 */
export function buildWhatsAppErrorInfo(
  metaError: any,
  fallbackMessage?: string,
  httpStatus?: number,
): WhatsAppErrorInfo {
  const code: number | undefined = typeof metaError?.code === 'number' ? metaError.code : undefined;
  const title: string | undefined = metaError?.title || metaError?.type || undefined;
  const details: string | undefined =
    metaError?.error_data?.details || metaError?.details || metaError?.message || fallbackMessage || undefined;

  const known = code !== undefined ? KNOWN[code] : undefined;
  if (known) {
    return { code, title, details, category: known.category, reason: known.reason };
  }

  if (code === undefined && !metaError) {
    const isNetwork = httpStatus === undefined;
    return {
      title: isNetwork ? 'No response from WhatsApp API' : undefined,
      details: fallbackMessage,
      category: isNetwork ? 'NETWORK' : 'UNKNOWN',
      reason: fallbackMessage || 'Unknown error',
    };
  }

  return {
    code,
    title,
    details,
    category: 'UNKNOWN',
    reason: details || title || 'Unknown error',
  };
}
