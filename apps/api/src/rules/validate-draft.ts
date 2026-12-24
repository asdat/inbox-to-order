import {
  BLOCKING,
  type DraftLine,
  type DraftOrder,
  type ExtractedOrder,
  type Flag,
  type FlagCode,
  type ProposedDraft,
} from '@ito/shared';
import * as customers from '../db/customers';
import * as prices from '../db/prices';
import * as products from '../db/products';
import type { TenantScope } from '../db/scope';
import * as stock from '../db/stock';
import { senderDomain } from '../intake/sender';
import { normaliseUnit } from './units';

export const LOW_MATCH = 0.75;
/** No real order line in either catalogue is near this; anything above is a typo. */
export const MAX_LINE_QTY = 100_000;
const COUNTABLE = new Set(['piece', 'bag', 'pallet', 'box', 'ream', 'pack']);

export interface ValidateContext {
  extracted: ExtractedOrder | null;
  today: string;
  acknowledged?: string[];
  /**
   * The message's From address (not the model's reading of it) and whether its domain was
   * authenticated. Missing means unknown, which is treated as unverified.
   */
  sender?: { address: string; verified: boolean } | null;
}

/**
 * Deterministic server rules over a proposed draft. Used for the agent's proposal and for every
 * rep edit, so a flag can only disappear when its cause is fixed (or a warn is acknowledged).
 */
export async function validateDraft(
  s: TenantScope,
  proposal: ProposedDraft,
  ctx: ValidateContext,
): Promise<Pick<DraftOrder, 'customerId' | 'lines' | 'flags' | 'totalCents'>> {
  const flags: Flag[] = [];
  const ack = new Set(ctx.acknowledged ?? []);
  const flag = (
    code: FlagCode,
    lineIndex: number | null,
    reason: string,
    source: Flag['source'] = 'rules',
  ) => {
    const id = `${code}:${lineIndex ?? 'order'}`;
    if (flags.some((f) => f.id === id)) return;
    const severity = BLOCKING.includes(code) ? 'block' : 'warn';
    flags.push({
      id,
      code,
      severity,
      lineIndex,
      reason,
      source,
      acknowledged: severity === 'warn' && ack.has(id),
    });
  };

  const customer = proposal.customerId ? await customers.get(s, proposal.customerId) : null;
  if (!customer)
    flag('unknown_customer', null, 'No customer account matches this sender. Pick the customer.');
  // The agent may match a customer from text in the email (a name or number), which anyone can
  // write. Only the real sender address says the order came from that customer.
  // Fail closed: no customer counts as confirmed by its sender unless the From domain is
  // authenticated and on the customer's list.
  if (customer) {
    const domain = senderDomain(ctx.sender?.address);
    if (!domain) flag('sender_unverified', null, 'The message has no usable sender address.');
    else if (!customer.emailDomains.some((d) => d.toLowerCase() === domain))
      flag(
        'sender_unverified',
        null,
        `The sender ${ctx.sender!.address.trim()} is not on ${customer.name}'s known email domains. Check the order came from them.`,
      );
    else if (!ctx.sender!.verified)
      flag(
        'sender_unverified',
        null,
        `The sender ${ctx.sender!.address.trim()} could not be authenticated (no DMARC pass). Check the order came from ${customer.name}.`,
      );
  }

  const lines: DraftLine[] = [];
  for (const [i, l] of proposal.lines.entries()) {
    const product = l.productId ? await products.get(s, l.productId) : null;
    if (!product) {
      flag('line_unmatched', i, `"${l.raw}" is not matched to a catalogue product.`);
      lines.push({
        raw: l.raw,
        productId: null,
        sku: null,
        name: null,
        qty: l.qty,
        unit: l.unit,
        unitPriceCents: null,
        lineTotalCents: null,
        confidence: l.confidence,
        stockAvailable: null,
      });
      continue;
    }
    const salesUnit = normaliseUnit(product.unit) ?? product.unit;
    const lineUnit = normaliseUnit(l.unit) ?? l.unit;
    if (lineUnit !== salesUnit)
      flag(
        'unit_assumed',
        i,
        `Quantity was given in ${l.unit}; ${product.sku} is sold per ${product.unit}. Check the quantity.`,
      );
    if (!(l.qty > 0) || l.qty > MAX_LINE_QTY || (COUNTABLE.has(salesUnit) && !Number.isInteger(l.qty))) {
      flag('qty_invalid', i, `Quantity ${l.qty} ${product.unit} is not valid for ${product.sku}.`);
    }
    const unitPrice = customer
      ? await prices.get(s, customer.id, product.id)
      : await prices.listPrice(s, product.id);
    if (unitPrice === null) flag('price_missing', i, `No price for ${product.sku}.`);
    if (l.confidence < LOW_MATCH)
      flag(
        'low_match',
        i,
        `Low confidence (${Math.round(l.confidence * 100)}%) that "${l.raw}" is ${product.sku}.`,
      );
    const available = await stock.get(s, product.id);
    if (available < l.qty)
      flag(
        'stock_short',
        i,
        `${product.sku}: ${l.qty} ordered, ${available} in stock (sold per ${product.unit}).`,
      );
    if (product.minQty > 0 && l.qty < product.minQty)
      flag('below_min_qty', i, `${product.sku} has a minimum of ${product.minQty} ${product.unit}.`);
    lines.push({
      raw: l.raw,
      productId: product.id,
      sku: product.sku,
      name: product.name,
      qty: l.qty,
      unit: product.unit,
      unitPriceCents: unitPrice,
      lineTotalCents: unitPrice === null ? null : Math.round(unitPrice * l.qty),
      confidence: l.confidence,
      stockAvailable: available,
    });
  }

  const totalCents = lines.reduce((sum, l) => sum + (l.lineTotalCents ?? 0), 0);
  if (customer && customer.balanceCents + totalCents > customer.creditLimitCents) {
    const free = (customer.creditLimitCents - customer.balanceCents) / 100;
    flag(
      'credit_exceeded',
      null,
      `Order total €${(totalCents / 100).toFixed(2)} exceeds the available credit of €${free.toFixed(2)}.`,
    );
  }
  const date = ctx.extracted?.requestedDelivery;
  if (date && date < ctx.today) flag('date_past', null, `Requested delivery date ${date} is in the past.`);

  for (const f of proposal.agentFlags) flag(f.code, f.lineIndex, f.reason, 'agent');

  return { customerId: customer?.id ?? null, lines, flags, totalCents };
}
