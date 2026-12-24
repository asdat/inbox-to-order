import PostalMime from 'postal-mime';

export interface InboundAttachment {
  filename: string;
  mediaType: string;
  bytes: Uint8Array;
}
export interface InboundInput {
  from: string;
  subject: string;
  text: string;
  messageIdHeader: string | null;
  attachments: InboundAttachment[];
  sampleId: string | null;
  /** Set only by the Email Routing handler, after checking DMARC (see intake/sender.ts). */
  senderVerified?: boolean;
}

const toBytes = (c: string | ArrayBuffer | Uint8Array): Uint8Array =>
  typeof c === 'string' ? new TextEncoder().encode(c) : c instanceof Uint8Array ? c : new Uint8Array(c);

export async function parseEml(raw: ArrayBuffer | string): Promise<InboundInput> {
  return (await parseEmlWithHeaders(raw)).input;
}

/** parseEml plus the raw headers in message order, for the Email Routing handler. */
export async function parseEmlWithHeaders(
  raw: ArrayBuffer | string,
): Promise<{ input: InboundInput; headers: { key: string; value: string }[] }> {
  const email = await PostalMime.parse(raw);
  const headers = email.headers.map((h) => ({ key: h.key, value: h.value }));
  const text =
    email.text ??
    (email.html
      ? email.html
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      : '');
  const input: InboundInput = {
    from: email.from?.address ?? '',
    subject: email.subject ?? '',
    text,
    messageIdHeader: email.messageId ?? null,
    attachments: email.attachments.map((a, i) => ({
      filename: safeName(a.filename ?? `attachment-${i + 1}`),
      mediaType: a.mimeType,
      bytes: toBytes(a.content),
    })),
    sampleId: null,
  };
  return { input, headers };
}

export function safeName(name: string): string {
  const cleaned = name.replace(/[^\w.-]+/g, '_').replace(/^\.+/, '');
  return cleaned.slice(0, 100) || 'file';
}
