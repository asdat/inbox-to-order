import type { TenantSettings } from '../db/tenants';
import type { ProductAttributes } from '../db/products';

export interface SeedProduct {
  id: string;
  sku: string;
  name: string;
  description: string;
  unit: string;
  packSize: number;
  minQty: number;
  attributes: ProductAttributes;
  priceCents: number;
}
export interface SeedCustomer {
  id: string;
  customerNumber: string;
  name: string;
  emailDomains: string[];
  contactEmail: string;
  shippingAddress: string;
  creditLimitCents: number;
  balanceCents: number;
  priceListId: string;
}
export interface SeedTenant {
  tenant: { id: string; name: string; niche: string; settings: TenantSettings };
  priceLists: { id: string; name: string; discount: number }[];
  customers: SeedCustomer[];
  products: SeedProduct[];
  stock: { productId: string; qty: number }[];
}

/** Small deterministic PRNG (mulberry32) so the seed is identical on every run. */
export function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const productId = (sku: string) => `prd_${sku.toLowerCase()}`;
export const slug = (s: string) =>
  s
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export function product(
  sku: string,
  name: string,
  unit: string,
  priceEur: number,
  extra: Partial<Pick<SeedProduct, 'description' | 'packSize' | 'minQty' | 'attributes'>> = {},
): SeedProduct {
  return {
    id: productId(sku),
    sku,
    name,
    description: extra.description ?? name,
    unit,
    packSize: extra.packSize ?? 1,
    minQty: extra.minQty ?? 0,
    attributes: extra.attributes ?? {},
    priceCents: Math.round(priceEur * 100),
  };
}

export const DEFAULT_MODELS = {
  anthropic: { extract: 'claude-haiku-5-5', resolve: 'claude-sonnet-5-5' },
  openai: { extract: 'gpt-5-mini', resolve: 'gpt-5' },
};
