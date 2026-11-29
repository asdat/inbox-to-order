import { DEFAULT_MODELS, product, prng, type SeedProduct, type SeedTenant } from './types';

function catalog(): SeedProduct[] {
  const out: SeedProduct[] = [];
  const add = (p: SeedProduct) => out.push(p);

  // Cement: bagged (25 kg, 40 bags per pallet) and bulk by the tonne.
  const cements: [string, string, number][] = [
    ['CEM-I-525', 'CEM I 52.5R', 8.4],
    ['CEM-I-425', 'CEM I 42.5R', 7.6],
    ['CEM-II-AM', 'CEM II/A-M 42.5R', 6.9],
    ['CEM-II-BM', 'CEM II/B-M 32.5R', 6.2],
    ['CEM-III-A', 'CEM III/A 42.5N', 7.1],
    ['CEM-WHITE', 'White cement CEM I 52.5R', 13.9],
  ];
  for (const [code, name, bag] of cements) {
    add(
      product(`BM-${code}-25`, `Cement ${name}, 25 kg bag`, 'bag', bag, {
        description: `Portland cement ${name} in 25 kg bags, 40 bags per pallet`,
        attributes: { kgPerUnit: 25, unitsPerPallet: 40 },
      }),
    );
    if (code !== 'CEM-WHITE')
      add(
        product(`BM-${code}-BULK`, `Cement ${name}, bulk`, 't', bag * 32, {
          description: `Bulk cement ${name} delivered by silo truck`,
          minQty: 5,
        }),
      );
  }

  // Masonry blocks, sold per piece with pallet quantities.
  const clay: [number, number, number][] = [
    [8, 120, 0.85],
    [10, 100, 1.05],
    [12, 90, 1.25],
    [19, 72, 1.75],
    [25, 60, 2.35],
    [30, 50, 2.9],
    [38, 40, 3.6],
    [44, 32, 4.4],
  ];
  for (const [cm, perPallet, price] of clay) {
    add(
      product(`BM-BLK-${cm}-POR`, `Porous clay block ${cm} cm · ${perPallet} pcs/pallet`, 'piece', price, {
        attributes: { unitsPerPallet: perPallet },
      }),
    );
  }
  for (const [cm, perPallet, price] of [
    [10, 120, 0.95],
    [15, 90, 1.25],
    [20, 72, 1.55],
    [25, 60, 1.85],
  ] as const) {
    add(
      product(`BM-BLK-${cm}-CON`, `Concrete block ${cm} cm · ${perPallet} pcs/pallet`, 'piece', price, {
        attributes: { unitsPerPallet: perPallet },
      }),
    );
  }
  for (const [cm, perPallet, price] of [
    [7.5, 160, 1.4],
    [10, 120, 1.8],
    [15, 80, 2.6],
    [20, 60, 3.4],
    [25, 48, 4.2],
    [30, 40, 5.0],
  ] as const) {
    add(
      product(
        `BM-BLK-${String(cm).replace('.', '')}-AAC`,
        `Aerated concrete block ${cm} cm · ${perPallet} pcs/pallet`,
        'piece',
        price,
        { attributes: { unitsPerPallet: perPallet } },
      ),
    );
  }

  // Reinforcement.
  for (const [mesh, price] of [
    ['Q131', 27],
    ['Q188', 38.5],
    ['Q257', 52],
    ['Q335', 66],
    ['Q385', 76],
    ['R188', 33],
    ['R257', 45],
  ] as const) {
    add(product(`BM-MESH-${mesh}`, `Reinforcing mesh ${mesh}, 6 × 2.15 m`, 'piece', price));
    add(product(`BM-MESH-${mesh}-5`, `Reinforcing mesh ${mesh}, 5 × 2.15 m`, 'piece', price * 0.84));
  }
  for (const d of [6, 8, 10, 12, 14, 16, 20, 25, 28, 32]) {
    const perT = 760 + (d <= 10 ? 35 : 0);
    add(
      product(`BM-REBAR-B500-${d}`, `Rebar B500B Ø${d} mm, 12 m bars`, 't', perT, {
        description: `Ribbed reinforcing steel B500B, diameter ${d} mm, 12 m bars`,
        minQty: 0.1,
      }),
    );
    if (d <= 12)
      add(product(`BM-REBAR-B500-${d}-COIL`, `Rebar B500B Ø${d} mm, coil`, 't', perT - 15, { minQty: 0.5 }));
  }
  add(
    product('BM-WIRE-TIE-1', 'Binding wire 1.4 mm, 25 kg coil', 'piece', 39, {
      attributes: { kgPerUnit: 25 },
    }),
  );
  add(product('BM-SPACER-25', 'Rebar spacers 25 mm, bag of 250', 'bag', 14));
  add(product('BM-SPACER-40', 'Rebar spacers 40 mm, bag of 250', 'bag', 16));

  // Aggregates and sand by the tonne (bulk density for m³ conversion).
  for (const [frac, kind, price, density] of [
    ['0-4', 'Crushed sand', 17, 1.6],
    ['4-8', 'Washed gravel', 19.5, 1.55],
    ['8-16', 'Washed gravel', 19.5, 1.55],
    ['16-32', 'Washed gravel', 18.5, 1.55],
    ['0-16', 'Gravel', 19.5, 1.7],
    ['0-32', 'Gravel', 18, 1.75],
    ['0-63', 'Crushed stone base', 15.5, 1.8],
    ['32-63', 'Crushed stone', 16.5, 1.5],
    ['8-16-C', 'Crushed stone', 18, 1.5],
    ['16-32-C', 'Crushed stone', 17.5, 1.5],
  ] as const) {
    add(
      product(`BM-AGG-${frac}`, `${kind} ${frac.replace(/-C$/, '')} mm, sold by tonne`, 't', price, {
        attributes: { tPerM3: density },
      }),
    );
  }
  for (const [code, name, price, density] of [
    ['SAND-0-4', 'Washed sand 0–4 mm', 21, 1.6],
    ['SAND-0-2', 'Fine washed sand 0–2 mm', 23, 1.55],
    ['SAND-PLAST', 'Plaster sand 0–1 mm', 26, 1.5],
    ['SAND-PLAY', 'Play sand, washed', 29, 1.5],
  ] as const) {
    add(product(`BM-${code}`, `${name}, sold by tonne`, 't', price, { attributes: { tPerM3: density } }));
  }
  for (const [code, name, kg, price] of [
    ['SAND-0-4-BAG', 'Washed sand 0–4 mm, big bag 1 t', 1000, 42],
    ['AGG-0-32-BAG', 'Gravel 0–32 mm, big bag 1 t', 1000, 39],
  ] as const) {
    add(product(`BM-${code}`, name, 'bag', price, { attributes: { kgPerUnit: kg } }));
  }

  // Ready-mix concrete, delivered (minimum load 3 m³).
  for (const cls of ['C12/15', 'C16/20', 'C20/25', 'C25/30', 'C30/37', 'C35/45', 'C40/50', 'C45/55']) {
    const base =
      78 + ['C12/15', 'C16/20', 'C20/25', 'C25/30', 'C30/37', 'C35/45', 'C40/50', 'C45/55'].indexOf(cls) * 7;
    const code = cls.replace('/', '-');
    add(
      product(`BM-RMC-${code}`, `Ready-mix concrete ${cls}, delivered`, 'm3', base, {
        minQty: 3,
        attributes: { tPerM3: 2.4 },
      }),
    );
    add(
      product(`BM-RMC-${code}-XC2`, `Ready-mix concrete ${cls} XC2, delivered`, 'm3', base + 6, {
        minQty: 3,
        attributes: { tPerM3: 2.4 },
      }),
    );
  }
  add(product('BM-RMC-PUMP', 'Concrete pump hire, per hour', 'piece', 145));
  add(product('BM-RMC-SCREED', 'Ready-mix screed CT-C25-F4, delivered', 'm3', 92, { minQty: 3 }));

  // Bagged mortars, plasters and adhesives (25 kg, 48 per pallet).
  const bagged: [string, string, number][] = [
    ['MORT-M5', 'Masonry mortar M5', 4.9],
    ['MORT-M10', 'Masonry mortar M10', 5.6],
    ['MORT-THIN', 'Thin-bed mortar for clay blocks', 9.8],
    ['MORT-AAC', 'Thin-bed adhesive for aerated blocks', 8.9],
    ['PLAST-LIME', 'Lime-cement base plaster', 6.4],
    ['PLAST-GYP', 'Gypsum machine plaster', 7.2],
    ['PLAST-FINE', 'Fine finishing plaster', 9.1],
    ['PLAST-MACH', 'Machine plaster, exterior', 7.9],
    ['SCREED-CT20', 'Floor screed CT-C20', 5.2],
    ['SCREED-SL', 'Self-levelling compound', 14.5],
    ['TILE-C1', 'Tile adhesive C1T', 7.9],
    ['TILE-C2', 'Tile adhesive C2TE', 11.9],
    ['TILE-S1', 'Flexible tile adhesive C2TE S1', 16.9],
    ['GROUT-GR', 'Tile grout, grey', 12.5],
    ['ETICS-ADH', 'ETICS adhesive and base coat', 10.9],
    ['ETICS-TOP', 'Silicate render 1.5 mm', 34.9],
    ['REPAIR-R4', 'Concrete repair mortar R4', 22.9],
    ['GROUT-NS', 'Non-shrink grout', 19.9],
    ['LIME-HYD', 'Hydrated lime', 6.9],
    ['WP-SLURRY', 'Waterproofing slurry, 2-component', 39.0],
  ];
  for (const [code, name, price] of bagged) {
    add(
      product(`BM-${code}-25`, `${name}, 25 kg bag`, 'bag', price, {
        attributes: { kgPerUnit: 25, unitsPerPallet: 48 },
      }),
    );
  }

  // Bricks, roofing, insulation.
  for (const [code, name, perPallet, price] of [
    ['BRICK-NF', 'Solid clay brick NF 250×120×65', 400, 0.55],
    ['BRICK-FACE-R', 'Facing brick, red', 480, 0.89],
    ['BRICK-FACE-A', 'Facing brick, anthracite', 480, 1.15],
    ['BRICK-FIRE', 'Fire brick 230×114×64', 300, 2.4],
    ['ROOF-TILE-CL', 'Clay roof tile, interlocking, red', 240, 1.25],
    ['ROOF-TILE-CO', 'Concrete roof tile, anthracite', 240, 0.98],
    ['ROOF-RIDGE', 'Ridge tile, clay', 100, 3.4],
    ['PAVER-6-GR', 'Concrete paver 6 cm, grey', 120, 0.62],
    ['PAVER-8-GR', 'Concrete paver 8 cm, grey', 100, 0.78],
    ['KERB-100', 'Concrete kerb 100×15×25', 40, 7.9],
  ] as const) {
    add(
      product(`BM-${code}`, `${name} · ${perPallet} pcs/pallet`, 'piece', price, {
        attributes: { unitsPerPallet: perPallet },
      }),
    );
  }
  for (const [kind, sizes, perM2cm] of [
    ['EPS', [5, 8, 10, 12, 15, 20], 0.62],
    ['XPS', [3, 5, 8, 10], 1.45],
    ['MW', [5, 10, 15, 20], 0.78],
  ] as const) {
    for (const cm of sizes) {
      const label = kind === 'MW' ? 'Mineral wool slab' : `${kind} insulation board`;
      add(product(`BM-INS-${kind}-${cm}`, `${label} ${cm} cm`, 'm2', perM2cm * cm));
    }
  }
  for (const [code, name, price] of [
    ['MEMB-BIT-4', 'Bitumen membrane 4 mm, 10 m² roll', 48],
    ['MEMB-BIT-3', 'Bitumen membrane 3 mm, 10 m² roll', 39],
    ['MEMB-PE-02', 'PE vapour barrier 0.2 mm, 50 m² roll', 29],
    ['MEMB-GEO-200', 'Geotextile 200 g/m², 100 m² roll', 59],
    ['MEMB-DIMPLE', 'Dimpled drainage membrane, 20 m² roll', 64],
    ['MEMB-ROOF', 'Breathable roof membrane, 75 m² roll', 89],
  ] as const) {
    add(product(`BM-${code}`, name, 'piece', price));
  }

  // Drainage pipes and fittings.
  for (const d of [110, 125, 160, 200]) {
    for (const len of [1, 2, 3, 6])
      add(
        product(
          `BM-PIPE-KG-${d}-${len}`,
          `PVC sewer pipe KG Ø${d} mm, ${len} m`,
          'piece',
          d * 0.045 * len + 2,
        ),
      );
    add(product(`BM-PIPE-KG-${d}-BEND`, `PVC sewer bend Ø${d} mm, 45°`, 'piece', d * 0.04));
  }
  for (const d of [100, 160])
    add(product(`BM-PIPE-DRAIN-${d}`, `Perforated drainage pipe Ø${d} mm, 50 m coil`, 'piece', d * 0.9));

  // Drywall: boards, profiles, finishing.
  for (const [kind, label, price] of [
    ['STD', 'Gypsum board', 3.2],
    ['H2', 'Moisture-resistant gypsum board', 4.4],
    ['F', 'Fire-resistant gypsum board', 4.9],
  ] as const) {
    for (const mm of [12.5, 15]) {
      for (const m of [2.0, 2.6, 3.0]) {
        add(
          product(
            `BM-GKB-${kind}-${String(mm).replace('.', '')}-${m * 10}`,
            `${label} ${mm} mm, 1.2 × ${m} m`,
            'piece',
            price * m * 1.2 * (mm / 12.5),
          ),
        );
      }
    }
  }
  for (const prof of ['CW', 'UW', 'CD', 'UD']) {
    for (const w of prof.startsWith('C') && prof !== 'CD'
      ? [50, 75, 100]
      : prof === 'UW'
        ? [50, 75, 100]
        : [27]) {
      for (const m of [3, 4])
        add(
          product(
            `BM-PROF-${prof}${w}-${m}`,
            `Drywall profile ${prof} ${w}, ${m} m`,
            'piece',
            1.1 * m + w / 50,
          ),
        );
    }
  }
  for (const [code, name, price] of [
    ['JOINT-FILL-25', 'Joint filler for gypsum board, 25 kg', 18.9],
    ['JOINT-TAPE', 'Paper joint tape 50 mm × 150 m', 6.5],
    ['SCREW-DRY-1000', 'Drywall screws 3.5 × 25, box of 1000', 9.9],
    ['PRIMER-DEEP-10', 'Deep primer, 10 l', 24.9],
    ['PAINT-INT-15', 'Interior wall paint, white, 15 l', 49],
    ['PAINT-EXT-15', 'Exterior facade paint, white, 15 l', 89],
    ['PRIMER-CONT-5', 'Contact primer for concrete, 5 kg', 21.9],
  ] as const) {
    add(product(`BM-${code}`, name, 'piece', price));
  }
  // Lintels and precast.
  for (const len of [100, 125, 150, 175, 200, 225, 250, 275, 300]) {
    add(product(`BM-LINT-CLAY-${len}`, `Clay lintel 11.5 × 7.1 cm, ${len} cm`, 'piece', 4 + len * 0.05));
    add(
      product(
        `BM-LINT-CON-${len}`,
        `Prestressed concrete lintel 12 × 12 cm, ${len} cm`,
        'piece',
        6 + len * 0.07,
      ),
    );
  }
  for (const d of [60, 80, 100, 120, 150])
    add(product(`BM-RING-${d}`, `Concrete manhole ring Ø${d} cm, 50 cm high`, 'piece', d * 0.75));

  // Formwork timber and consumables.
  for (const [code, name, price] of [
    ['TIMB-BOARD-24', 'Formwork board 24 mm, spruce', 289],
    ['TIMB-BEAM-H20', 'Formwork beam H20, 3.9 m', 24],
    ['TIMB-PLY-21', 'Formwork plywood 21 mm, 2.5 × 1.25 m', 49],
    ['TIMB-BATTEN-5x8', 'Batten 5 × 8 cm, 4 m', 4.6],
    ['TIMB-SQ-10x10', 'Square timber 10 × 10 cm, 4 m', 11.9],
  ] as const) {
    add(product(`BM-${code}`, name, code === 'TIMB-BOARD-24' ? 'm3' : 'piece', price));
  }
  const tools: [string, string, number][] = [
    ['TOOL-WHEEL', 'Wheelbarrow 100 l', 69],
    ['TOOL-SHOVEL', 'Shovel, steel handle', 19],
    ['TOOL-TROWEL', 'Brick trowel', 9],
    ['TOOL-LEVEL-120', 'Spirit level 120 cm', 29],
    ['TOOL-MIXER', 'Concrete mixer 160 l', 389],
    ['TOOL-BUCKET', 'Builder bucket 12 l', 3.5],
    ['NAILS-70-5', 'Nails 70 mm, 5 kg box', 14.9],
    ['NAILS-100-5', 'Nails 100 mm, 5 kg box', 14.9],
    ['SCREW-ANCH-10', 'Concrete anchors M10, box of 50', 24.9],
    ['FOAM-PU-750', 'PU foam 750 ml', 6.9],
    ['SEAL-SIL', 'Silicone sealant, transparent', 5.9],
    ['TAPE-DUCT', 'Duct tape 50 mm × 50 m', 6.4],
    ['GLOVES-12', 'Work gloves, pack of 12', 18],
    ['HELMET', 'Safety helmet', 9.5],
    ['DISC-125', 'Cutting disc 125 mm, box of 10', 15],
  ];
  for (const [code, name, price] of tools) add(product(`BM-${code}`, name, 'piece', price));
  return out;
}

export function buildTenant(): SeedTenant {
  const products = catalog();
  const rnd = prng(7707);
  const stock = products.map((p) => {
    const base = p.unit === 't' ? 400 : p.unit === 'm3' ? 999 : p.unit === 'bag' ? 900 : 1500;
    let qty = Math.round(base * (0.2 + rnd()));
    if (p.unit === 'm3') qty = 999;
    if (p.sku.startsWith('BM-REBAR')) qty = Math.round(3 + rnd() * 10);
    if (p.sku === 'BM-REBAR-B500-12') qty = 8;
    if (p.sku === 'BM-REBAR-B500-10') qty = 5;
    if (p.sku === 'BM-BLK-30-POR') qty = 150;
    if (p.sku === 'BM-MESH-Q385') qty = 0;
    return { productId: p.id, qty };
  });
  const c = (
    num: string,
    name: string,
    domain: string,
    contact: string,
    addr: string,
    limitEur: number,
    balEur: number,
    pl: string,
  ) => ({
    id: `cus_${num.toLowerCase()}`,
    customerNumber: num,
    name,
    emailDomains: [domain],
    contactEmail: `${contact}@${domain}`,
    shippingAddress: addr,
    creditLimitCents: limitEur * 100,
    balanceCents: balEur * 100,
    priceListId: pl,
  });
  return {
    tenant: {
      id: 'build',
      name: 'NordBuild Materials',
      niche: 'build',
      settings: {
        provider: 'openai',
        models: DEFAULT_MODELS,
        maxSteps: 12,
        maxCostUsd: 0.1,
        inboxAddress: 'build@orders.asdat.dev',
        orderPrefix: 'NB',
      },
    },
    priceLists: [
      { id: 'pl_build_std', name: 'Standard', discount: 0 },
      { id: 'pl_build_trade', name: 'Trade', discount: 0.06 },
    ],
    customers: [
      c(
        'KG-0142',
        'Kovač Gradnja d.o.o.',
        'kovac-gradnja.example',
        'ivana.kovac',
        'Gradilište Sesvete, Zagreb',
        10000,
        8920,
        'pl_build_trade',
      ),
      c(
        'BH-0077',
        'Bauer Hochbau GmbH',
        'bauer-hochbau.example',
        'einkauf',
        'Baustelle Nord, Graz',
        50000,
        12400,
        'pl_build_trade',
      ),
      c(
        'AH-0210',
        'Adriatic Homes Ltd',
        'adriatichomes.example',
        'procurement',
        'Site 4, Trogir',
        25000,
        3100,
        'pl_build_std',
      ),
      c(
        'SM-0033',
        'Split Marina Works',
        'splitmarina.example',
        'nabava',
        'Marina pier 2, Split',
        15000,
        0,
        'pl_build_std',
      ),
      c(
        'ZS-0018',
        'Zelena Stanogradnja d.o.o.',
        'zelena-stan.example',
        'ured',
        'Ulica lipa 12, Osijek',
        20000,
        6400,
        'pl_build_trade',
      ),
      c(
        'PR-0091',
        'Petrović Renovations',
        'petrovic-reno.example',
        'marko',
        'Ilica 210, Zagreb',
        4000,
        950,
        'pl_build_std',
      ),
    ],
    products,
    stock,
  };
}
