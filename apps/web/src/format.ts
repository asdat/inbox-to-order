const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });

export const fmtEur = (cents: number | null | undefined) => (cents == null ? '—' : eur.format(cents / 100));
export const fmtUsd = (usd: number) => '$' + usd.toFixed(4);
export const fmtSec = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : (ms / 1000).toFixed(1) + ' s');
export const fmtInt = (n: number) => n.toLocaleString('en-US');
export function fmtAgo(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
export const PROVIDER_NAMES: Record<string, string> = { anthropic: 'Claude', openai: 'OpenAI' };
export const providerName = (p: string) => PROVIDER_NAMES[p] ?? p;

export const STATUS: Record<string, { text: string; cls: string }> = {
  received: { text: 'Queued', cls: 'p-n' },
  processing: { text: 'Agent working', cls: 'p-acc' },
  awaiting_approval: { text: 'To review', cls: 'p-warn' },
  approved: { text: 'Approved', cls: 'p-ok' },
  rejected: { text: 'Rejected', cls: 'p-n' },
  not_an_order: { text: 'Not an order', cls: 'p-n' },
  failed: { text: 'Failed', cls: 'p-bad' },
  budget_reached: { text: 'Budget reached', cls: 'p-bad' },
};

export const FLAG_NAMES: Record<string, string> = {
  unknown_customer: 'Customer',
  line_unmatched: 'No match',
  price_missing: 'Price',
  qty_invalid: 'Quantity',
  sku_ambiguous: 'Ambiguous',
  low_match: 'Weak match',
  stock_short: 'Stock',
  credit_exceeded: 'Credit',
  unit_assumed: 'Unit',
  below_min_qty: 'Minimum',
  date_past: 'Date',
  sender_unverified: 'Sender',
  other: 'Note',
};
