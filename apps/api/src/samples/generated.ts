// Hand-written until Task 20 generates this file from evals/datasets.
export const GENERATED_SAMPLES: {
  id: string;
  tenantId: string;
  title: string;
  input: {
    from: string;
    subject: string;
    text: string;
    messageIdHeader: null;
    sampleId: string;
    attachments: { filename: string; mediaType: string; base64: string }[];
  };
}[] = [
  {
    id: 'of-clean-1',
    tenantId: 'office',
    title: 'Lumen Legal: paper and toner',
    input: {
      from: 'office@lumenlegal.example',
      subject: 'Monthly order',
      text: 'Hi,\n\nplease send us 10 boxes of A4 80g white copy paper and 2 HP 59A toners.\n\nThanks,\nMaya\nLumen Legal LLP',
      messageIdHeader: null,
      sampleId: 'of-clean-1',
      attachments: [],
    },
  },
  {
    id: 'bm-clean-1',
    tenantId: 'build',
    title: 'Kovač Gradnja: cement and blocks',
    input: {
      from: 'ivana.kovac@kovac-gradnja.example',
      subject: 'Narudžba Sesvete',
      text: 'Pozdrav,\n\nmolim 80 vreća cementa CEM II 42.5 i 3 palete blokova 25 cm.\n\nHvala,\nIvana',
      messageIdHeader: null,
      sampleId: 'bm-clean-1',
      attachments: [],
    },
  },
];
