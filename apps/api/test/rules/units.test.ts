import { describe, expect, it } from 'vitest';
import type { Product } from '../../src/db/products';
import { convert, normaliseUnit } from '../../src/rules/units';

const p = (unit: string, attributes: Product['attributes'] = {}, packSize = 1): Product => ({
  id: 'x',
  sku: 'X',
  name: 'x',
  description: '',
  unit,
  packSize,
  minQty: 0,
  attributes,
});
const cement = p('bag', { kgPerUnit: 25, unitsPerPallet: 40 });
const block25 = p('piece', { unitsPerPallet: 60 });
const gravel = p('t', { tPerM3: 1.6 });
const ream = p('ream');
const penBox = p('box', {}, 50);

describe('convert', () => {
  it('tonnes of cement to 25 kg bags', () =>
    expect(convert(cement, 2, 't', 'bag')).toEqual({ qty: 80, factor: 40 }));
  it('pallets of blocks to pieces', () =>
    expect(convert(block25, 3, 'pallet', 'piece')).toMatchObject({ qty: 180 }));
  it('cubic metres of gravel to tonnes', () =>
    expect(convert(gravel, 10, 'm3', 't')).toMatchObject({ qty: 16 }));
  it('pallets of cement to bags', () =>
    expect(convert(cement, 2, 'pallet', 'bag')).toMatchObject({ qty: 80 }));
  it('pieces to boxes using pack size', () =>
    expect(convert(penBox, 100, 'piece', 'box')).toMatchObject({ qty: 2 }));
  it('same unit is identity', () => expect(convert(ream, 5, 'ream', 'ream')).toEqual({ qty: 5, factor: 1 }));
  it('errors when the product lacks a factor', () =>
    expect(convert(ream, 1, 't', 'ream')).toHaveProperty('error'));
  it('does not invent a mass for products without kgPerUnit', () =>
    expect(convert(block25, 1, 't', 'piece')).toHaveProperty('error'));
  it('accepts unit aliases', () => {
    expect(normaliseUnit('vreća')).toBe('bag');
    expect(normaliseUnit('m³')).toBe('m3');
    expect(normaliseUnit('pcs')).toBe('piece');
    expect(normaliseUnit('Paletten')).toBe('pallet');
    expect(normaliseUnit('tonnes')).toBe('t');
  });
});
