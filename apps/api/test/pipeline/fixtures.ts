import type { ExtractedOrder } from '@ito/shared';

export const kovacExtracted: ExtractedOrder = {
  isOrder: true,
  language: 'hr',
  customerHints: { name: 'Ivana', email: 'ivana.kovac@kovac-gradnja.example', customerNumber: null },
  lines: [{ raw: '80 vreća cementa CEM II 42.5', qty: 80, unit: 'bag' }],
  requestedDelivery: null,
  deliveryAddress: 'Gradilište Sesvete',
  notes: null,
};
export const kovacProposal = {
  customerId: 'cus_kg-0142',
  lines: [
    {
      raw: '80 vreća cementa CEM II 42.5',
      productId: 'prd_bm-cem-ii-am-25',
      qty: 80,
      unit: 'bag',
      confidence: 0.93,
      note: null,
    },
  ],
  agentFlags: [],
};
export const notAnOrder: ExtractedOrder = { ...kovacExtracted, isOrder: false, lines: [] };
