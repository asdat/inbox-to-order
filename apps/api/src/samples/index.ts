import type { InboundInput } from '../intake/parse';
import { GENERATED_SAMPLES } from './generated';

export interface Sample {
  id: string;
  tenantId: string;
  title: string;
  language: string;
  input: InboundInput;
  /** The eval case's expected answer; the demo provider (LLM_FAKE=1) replays it. */
  expected?: {
    isOrder: boolean;
    customerId: string | null;
    lines: { sku: string; qty: number; unit: string }[];
  };
}

export const SAMPLES: Sample[] = GENERATED_SAMPLES.map((s) => ({
  ...s,
  input: {
    ...s.input,
    attachments: s.input.attachments.map((a) => ({
      filename: a.filename,
      mediaType: a.mediaType,
      bytes: Uint8Array.from(atob(a.base64), (c) => c.charCodeAt(0)),
    })),
  },
}));
