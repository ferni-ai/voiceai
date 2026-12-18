/**
 * Meta WhatsApp Cloud API HTTP sender (Graph API v21.0).
 *
 * Only transmits payloads that already carry a verified approvalProofHash
 * produced by `buildWhatsAppOutboundPayload`. Dormant when Meta credentials
 * (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`) are not configured.
 *
 * @module services/messaging/whatsapp-cloud-client
 */

import type { WhatsAppOutboundPayload } from './whatsapp-adapter.js';

export interface WhatsAppSendResult {
  readonly ok: boolean;
  readonly messageId?: string;
  readonly error?: string;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export async function sendWhatsAppCloudMessage(params: {
  readonly phoneNumberId: string;
  readonly accessToken: string;
  readonly payload: WhatsAppOutboundPayload;
  readonly fetchImpl?: FetchLike;
}): Promise<WhatsAppSendResult> {
  if (!params.phoneNumberId || !params.accessToken) {
    return { ok: false, error: 'whatsapp_cloud_not_configured' };
  }
  const fetchImpl = params.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(params.phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: params.payload.messaging_product,
          to: params.payload.to,
          type: params.payload.type,
          text: params.payload.text,
        }),
      }
    );
    if (!res.ok) return { ok: false, error: `whatsapp_http_${res.status}` };
    const data = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ok: true, messageId: data.messages?.[0]?.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
