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
}

const toBytes = (c: string | ArrayBuffer | Uint8Array): Uint8Array =>
  typeof c === 'string' ? new TextEncoder().encode(c) : c instanceof Uint8Array ? c : new Uint8Array(c);

export async function parseEml(raw: ArrayBuffer | string): Promise<InboundInput> {
  const email = await PostalMime.parse(raw);
  const text =
    email.text ??
    (email.html
      ? email.html
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      : '');
  return {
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
}

export function safeName(name: string): string {
  const cleaned = name.replace(/[^\w.\-]+/g, '_').replace(/^\.+/, '');
  return cleaned.slice(0, 100) || 'file';
}
