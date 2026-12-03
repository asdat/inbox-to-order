import type { Product } from '../db/products';

export type Unit = 'piece' | 'bag' | 'pallet' | 'kg' | 't' | 'm3' | 'm2' | 'box' | 'ream' | 'pack';

const ALIASES: Record<string, Unit> = {
  piece: 'piece',
  pieces: 'piece',
  pcs: 'piece',
  pc: 'piece',
  kom: 'piece',
  komad: 'piece',
  komada: 'piece',
  stk: 'piece',
  stück: 'piece',
  stueck: 'piece',
  unit: 'piece',
  units: 'piece',
  ea: 'piece',
  each: 'piece',
  bag: 'bag',
  bags: 'bag',
  sack: 'bag',
  sacks: 'bag',
  vreća: 'bag',
  vreca: 'bag',
  vreće: 'bag',
  vrece: 'bag',
  vreća_: 'bag',
  säcke: 'bag',
  sack_: 'bag',
  pallet: 'pallet',
  pallets: 'pallet',
  paleta: 'pallet',
  palete: 'pallet',
  paletten: 'pallet',
  palette: 'pallet',
  plt: 'pallet',
  kg: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  t: 't',
  tonne: 't',
  tonnes: 't',
  ton: 't',
  tons: 't',
  tona: 't',
  tone: 't',
  m3: 'm3',
  'm³': 'm3',
  cbm: 'm3',
  kubik: 'm3',
  kubika: 'm3',
  'cubic metre': 'm3',
  'cubic meter': 'm3',
  m2: 'm2',
  'm²': 'm2',
  sqm: 'm2',
  box: 'box',
  boxes: 'box',
  kutija: 'box',
  kutije: 'box',
  karton: 'box',
  carton: 'box',
  cartons: 'box',
  schachtel: 'box',
  ream: 'ream',
  reams: 'ream',
  ris: 'ream',
  risa: 'ream',
  pack: 'pack',
  packs: 'pack',
  pak: 'pack',
  paket: 'pack',
  packung: 'pack',
  packet: 'pack',
};

export function normaliseUnit(u: string): Unit | null {
  return ALIASES[u.trim().toLowerCase().replace(/\.$/, '')] ?? null;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Kilograms in one `unit` of this product, when the product data defines it. */
function massKg(p: Product, unit: Unit): number | undefined {
  const a = p.attributes;
  const sales = normaliseUnit(p.unit);
  if (unit === 'kg') return 1;
  if (unit === 't') return 1000;
  if (unit === 'm3') return a.tPerM3 ? a.tPerM3 * 1000 : undefined;
  if (unit === sales) return a.kgPerUnit;
  if (unit === 'pallet' && a.kgPerUnit && a.unitsPerPallet) return a.kgPerUnit * a.unitsPerPallet;
  return undefined;
}

/** How many sales units are in one `unit`, without going through mass. */
function countPerUnit(p: Product, unit: Unit): number | undefined {
  const sales = normaliseUnit(p.unit);
  if (unit === sales) return 1;
  if (unit === 'pallet' && p.attributes.unitsPerPallet) return p.attributes.unitsPerPallet;
  if (unit === 'piece' && sales && ['box', 'pack', 'ream'].includes(sales) && p.packSize > 1)
    return 1 / p.packSize;
  return undefined;
}

function salesPerUnit(p: Product, unit: Unit): number | undefined {
  const direct = countPerUnit(p, unit);
  if (direct !== undefined) return direct;
  const sales = normaliseUnit(p.unit);
  if (!sales) return undefined;
  const from = massKg(p, unit);
  const per = sales === 'kg' || sales === 't' || sales === 'm3' ? massKg(p, sales) : p.attributes.kgPerUnit;
  return from !== undefined && per ? from / per : undefined;
}

/** Converts a quantity between units using the product's pack data. */
export function convert(
  p: Product,
  qty: number,
  from: string,
  to: string,
): { qty: number; factor: number } | { error: string } {
  const f = normaliseUnit(from);
  const t = normaliseUnit(to);
  if (!f) return { error: `Unknown unit ${from}` };
  if (!t) return { error: `Unknown unit ${to}` };
  if (f === t) return { qty, factor: 1 };
  const fromSales = salesPerUnit(p, f);
  const toSales = salesPerUnit(p, t);
  if (fromSales === undefined || toSales === undefined) {
    return { error: `Cannot convert ${f} to ${t} for ${p.sku}: the product has no factor for it` };
  }
  const factor = round(fromSales / toSales);
  return { qty: round(qty * factor), factor };
}
