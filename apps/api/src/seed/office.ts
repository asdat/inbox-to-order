import { DEFAULT_MODELS, product, prng, slug, type SeedProduct, type SeedTenant } from './types';

const COLOR: Record<string, string> = {
  blue: 'BU',
  black: 'BK',
  red: 'RD',
  green: 'GN',
  grey: 'GY',
  yellow: 'YE',
};

function catalog(): SeedProduct[] {
  const out: SeedProduct[] = [];
  const add = (p: SeedProduct) => out.push(p);

  // Paper: size × weight × pack, plus coloured and recycled lines.
  const sizes = { A4: 1, A3: 1.9, A5: 0.55 } as const;
  for (const [size, f] of Object.entries(sizes)) {
    for (const g of [80, 90, 100, 120, 160]) {
      const ream = 4.6 * f * (g / 80) ** 1.1;
      add(
        product(
          `OF-PAP-${size}-${g}-RM`,
          `Copy paper ${size} ${g} g white, 1 ream (500 sheets)`,
          'ream',
          ream,
        ),
      );
      add(
        product(
          `OF-PAP-${size}-${g}-BOX`,
          `Copy paper ${size} ${g} g white, box of 5 reams`,
          'box',
          ream * 4.75,
          {
            packSize: 5,
          },
        ),
      );
    }
    add(
      product(`OF-PAP-${size}-80-REC-RM`, `Recycled copy paper ${size} 80 g grey, 1 ream`, 'ream', 4.2 * f),
    );
    add(
      product(
        `OF-PAP-${size}-80-REC-BOX`,
        `Recycled copy paper ${size} 80 g grey, box of 5 reams`,
        'box',
        19.9 * f,
        { packSize: 5 },
      ),
    );
    add(product(`OF-PAP-${size}-80-IVO-RM`, `Copy paper ${size} 80 g ivory, 1 ream`, 'ream', 5.4 * f));
  }
  for (const c of ['yellow', 'blue', 'green', 'pink', 'orange']) {
    add(product(`OF-PAP-A4-80-${slug(c)}`, `Coloured copy paper A4 80 g ${c}, 1 ream`, 'ream', 6.9));
  }

  for (const c of ['white', 'yellow', 'blue', 'green', 'red']) {
    add(
      product(`OF-CARD-A4-160-${slug(c)}`, `Coloured card A4 160 g ${c}, pack of 250`, 'pack', 9.9, {
        packSize: 250,
      }),
    );
  }
  add(product('OF-PHOTO-A4-50', 'Glossy photo paper A4, 50 sheets', 'pack', 12.9));
  add(product('OF-PHOTO-10x15-100', 'Glossy photo paper 10 × 15 cm, 100 sheets', 'pack', 8.9));
  add(product('OF-ROLL-THERM-57', 'Thermal till rolls 57 mm, pack of 10', 'pack', 5.9));
  add(product('OF-ROLL-THERM-80', 'Thermal till rolls 80 mm, pack of 10', 'pack', 8.4));
  add(product('OF-PLOT-914', 'Plotter paper 914 mm × 50 m, 80 g', 'piece', 19.9));
  add(product('OF-PAP-LETTER-HEAD', 'Premium letterhead paper A4 100 g, 500 sheets', 'ream', 11.9));

  // Toner and ink for common office printers.
  const toners: [string, string, string, number][] = [
    ['HP', '59A', 'LaserJet Pro M404/M428', 89],
    ['HP', '59X', 'LaserJet Pro M404/M428, high yield', 139],
    ['HP', '26A', 'LaserJet Pro M402/M426', 79],
    ['HP', '26X', 'LaserJet Pro M402/M426, high yield', 129],
    ['HP', '05A', 'LaserJet P2035/P2055', 69],
    ['HP', '83A', 'LaserJet Pro M125/M201', 59],
    ['HP', '85A', 'LaserJet Pro P1102/M1132', 55],
    ['HP', '30A', 'LaserJet Pro M203/M227', 64],
    ['HP', '207A-K', 'Color LaserJet M255/M282, black', 72],
    ['HP', '207A-C', 'Color LaserJet M255/M282, cyan', 78],
    ['HP', '207A-M', 'Color LaserJet M255/M282, magenta', 78],
    ['HP', '207A-Y', 'Color LaserJet M255/M282, yellow', 78],
    ['BRO', 'TN2420', 'Brother HL-L2350/MFC-L2710', 62],
    ['BRO', 'TN2410', 'Brother HL-L2310/DCP-L2530', 49],
    ['BRO', 'TN3480', 'Brother HL-L5100/L6300', 99],
    ['BRO', 'TN243K', 'Brother HL-L3210/MFC-L3750, black', 58],
    ['BRO', 'TN243C', 'Brother HL-L3210/MFC-L3750, cyan', 61],
    ['BRO', 'TN243M', 'Brother HL-L3210/MFC-L3750, magenta', 61],
    ['BRO', 'TN243Y', 'Brother HL-L3210/MFC-L3750, yellow', 61],
    ['BRO', 'DR2400', 'Brother drum unit HL-L2350', 89],
    ['CAN', '054K', 'Canon i-SENSYS LBP621/MF641, black', 66],
    ['CAN', '054C', 'Canon i-SENSYS LBP621/MF641, cyan', 69],
    ['CAN', '054M', 'Canon i-SENSYS LBP621/MF641, magenta', 69],
    ['CAN', '054Y', 'Canon i-SENSYS LBP621/MF641, yellow', 69],
    ['CAN', '057', 'Canon i-SENSYS LBP223/MF443', 85],
    ['CAN', '057H', 'Canon i-SENSYS LBP223/MF443, high yield', 145],
    ['KYO', 'TK1170', 'Kyocera ECOSYS M2540/M2640', 74],
    ['KYO', 'TK3160', 'Kyocera ECOSYS P3045/P3050', 95],
    ['KYO', 'TK5240K', 'Kyocera ECOSYS P5026/M5526, black', 88],
    ['XER', '106R03621', 'Xerox Phaser 3330/WorkCentre 3335', 112],
  ];
  const brandName = { HP: 'HP', BRO: 'Brother', CAN: 'Canon', KYO: 'Kyocera', XER: 'Xerox' } as Record<
    string,
    string
  >;
  for (const [b, model, fits, price] of toners) {
    const label = b === 'HP' ? `HP ${model.replace(/-[KCMY]$/, 'A')}` : `${brandName[b]} ${model}`;
    add(
      product(`OF-TON-${b}-${model}`, `${label} toner (${fits})`, 'piece', price, {
        description: `${label} toner cartridge for ${fits}`,
      }),
    );
  }
  for (const c of ['black', 'cyan', 'magenta', 'yellow']) {
    add(
      product(
        `OF-INK-HP953-${slug(c)}`,
        `HP 953 ink cartridge ${c} (OfficeJet Pro 8710/8720)`,
        'piece',
        c === 'black' ? 34 : 26,
      ),
    );
    add(product(`OF-INK-EP603-${slug(c)}`, `Epson 603 ink ${c} (Expression Home XP-2100)`, 'piece', 14));
  }

  // Writing instruments.
  const pens: [string, string, number][] = [
    ['BALL', 'Ballpoint pen', 0.24],
    ['GEL', 'Gel pen', 0.62],
    ['ROLL', 'Rollerball pen', 1.1],
    ['MARK', 'Permanent marker', 0.95],
    ['WBM', 'Whiteboard marker', 0.9],
  ];
  for (const [code, name, unitPrice] of pens) {
    for (const color of ['blue', 'black', 'red', 'green']) {
      for (const n of [12, 50]) {
        add(
          product(
            `OF-PEN-${code}-${COLOR[color]}${n}`,
            `${name} ${color}, box of ${n}`,
            'box',
            unitPrice * n * (n === 50 ? 0.85 : 1),
            { packSize: n },
          ),
        );
      }
    }
  }
  for (const color of ['yellow', 'green', 'pink', 'orange', 'blue']) {
    add(
      product(`OF-HIGH-${slug(color)}10`, `Highlighter ${color}, pack of 10`, 'pack', 6.5, { packSize: 10 }),
    );
  }
  add(product('OF-PENC-HB12', 'Graphite pencil HB, box of 12', 'box', 3.2, { packSize: 12 }));
  add(product('OF-PENC-MECH05', 'Mechanical pencil 0.5 mm', 'piece', 2.4));

  // Filing.
  for (const w of [50, 80]) {
    for (const color of ['black', 'blue', 'red', 'green', 'grey', 'yellow']) {
      add(
        product(
          `OF-FILE-LEVER-${w}-${COLOR[color]}`,
          `Lever arch file A4, ${w} mm, ${color}`,
          'piece',
          w === 80 ? 2.4 : 2.2,
        ),
      );
    }
  }
  for (const r of [2, 4])
    for (const d of [25, 40])
      add(product(`OF-BIND-${r}R-${d}`, `Ring binder A4, ${r} rings, ${d} mm`, 'piece', 1.8 + d / 50));
  add(
    product('OF-POCK-A4-100', 'Punched pockets A4, 50 micron, pack of 100', 'pack', 4.9, { packSize: 100 }),
  );
  add(
    product('OF-POCK-A4-HD-50', 'Heavy-duty punched pockets A4, 90 micron, pack of 50', 'pack', 6.4, {
      packSize: 50,
    }),
  );
  for (const color of ['blue', 'red', 'green', 'yellow', 'manila']) {
    add(
      product(
        `OF-FOLD-A4-${slug(color).slice(0, 3)}`,
        `Square-cut folder A4 ${color}, pack of 100`,
        'pack',
        9.5,
        { packSize: 100 },
      ),
    );
  }
  add(product('OF-DIV-A4-10', 'Dividers A4, 10 tabs, coloured', 'piece', 1.4));
  add(product('OF-BOX-ARCH', 'Archive box, 80 mm, cardboard', 'piece', 1.9));

  // Notebooks and pads.
  for (const size of ['A4', 'A5']) {
    for (const rule of ['lined', 'squared', 'blank']) {
      for (const bind of ['spiral', 'hardcover']) {
        add(
          product(
            `OF-NB-${size}-${slug(rule).slice(0, 2)}-${bind === 'spiral' ? 'SP' : 'HC'}`,
            `Notebook ${size} ${rule}, ${bind}, 80 sheets`,
            'piece',
            (size === 'A4' ? 3.4 : 2.3) + (bind === 'hardcover' ? 1.5 : 0),
          ),
        );
      }
    }
  }
  for (const [s, p] of [
    ['38x51', 0.6],
    ['76x76', 1.1],
    ['76x127', 1.6],
  ] as const) {
    for (const color of ['yellow', 'neon'])
      add(
        product(
          `OF-NOTE-${s}-${slug(color).slice(0, 3)}`,
          `Sticky notes ${s} mm ${color}, 12 pads`,
          'pack',
          p * 12,
          { packSize: 12 },
        ),
      );
  }

  // Envelopes and labels.
  for (const [s, p] of [
    ['C4', 0.12],
    ['C5', 0.06],
    ['C6', 0.035],
    ['DL', 0.04],
  ] as const) {
    for (const color of ['white', 'brown']) {
      add(
        product(
          `OF-ENV-${s}-${slug(color).slice(0, 2)}-500`,
          `Envelope ${s} ${color}, self-seal, box of 500`,
          'box',
          p * 500,
          { packSize: 500 },
        ),
      );
      add(
        product(
          `OF-ENV-${s}-${slug(color).slice(0, 2)}-50`,
          `Envelope ${s} ${color}, self-seal, pack of 50`,
          'pack',
          p * 60,
          { packSize: 50 },
        ),
      );
    }
  }
  for (const [n, size] of [
    [8, '105x74'],
    [14, '105x42'],
    [21, '70x42'],
    [24, '70x37'],
    [65, '38x21'],
  ] as const) {
    add(
      product(`OF-LAB-${n}UP`, `Laser labels ${size} mm, ${n} per sheet, 100 sheets`, 'box', 14 + n / 10, {
        packSize: 100,
      }),
    );
  }

  // Desk supplies.
  const desk: [string, string, string, number][] = [
    ['OF-STAP-24-6', 'Staples 24/6, box of 1000', 'box', 0.9],
    ['OF-STAP-26-6', 'Staples 26/6, box of 1000', 'box', 0.9],
    ['OF-STAPLER-30', 'Desktop stapler, 30 sheets', 'piece', 6.9],
    ['OF-STAPLER-HD', 'Heavy-duty stapler, 200 sheets', 'piece', 29.0],
    ['OF-PUNCH-2H', 'Two-hole punch, 30 sheets', 'piece', 7.8],
    ['OF-CLIP-28', 'Paper clips 28 mm, box of 100', 'box', 0.7],
    ['OF-CLIP-BULL-32', 'Binder clips 32 mm, box of 12', 'box', 2.1],
    ['OF-TAPE-19', 'Clear tape 19 mm × 33 m', 'piece', 0.8],
    ['OF-TAPE-PACK', 'Packing tape brown 50 mm × 66 m', 'piece', 1.9],
    ['OF-GLUE-STICK', 'Glue stick 21 g', 'piece', 1.2],
    ['OF-SCISS-21', 'Office scissors 21 cm', 'piece', 3.4],
    ['OF-CUTTER-18', 'Utility knife 18 mm', 'piece', 2.6],
    ['OF-CALC-12', 'Desktop calculator, 12 digits', 'piece', 12.9],
    ['OF-TRAY-A4', 'Letter tray A4, black', 'piece', 4.5],
    ['OF-ORG-DESK', 'Desk organiser, mesh', 'piece', 9.9],
    ['OF-WB-90x60', 'Whiteboard 90 × 60 cm, magnetic', 'piece', 39.0],
    ['OF-WB-120x90', 'Whiteboard 120 × 90 cm, magnetic', 'piece', 69.0],
    ['OF-WB-ERASER', 'Whiteboard eraser', 'piece', 3.9],
    ['OF-LAMI-A4-100', 'Laminating pouches A4, 80 micron, 100', 'box', 11.5],
    ['OF-SHRED-P4', 'Paper shredder, P-4, 10 sheets', 'piece', 119.0],
    ['OF-BATT-AA-24', 'Alkaline batteries AA, pack of 24', 'pack', 11.9],
    ['OF-BATT-AAA-24', 'Alkaline batteries AAA, pack of 24', 'pack', 11.9],
    ['OF-COFFEE-1KG', 'Coffee beans, 1 kg', 'piece', 17.5],
    ['OF-CUPS-200', 'Paper cups 200 ml, pack of 100', 'pack', 3.9],
    ['OF-TISSUE-24', 'Facial tissues, box of 100, 24 boxes', 'box', 21.0],
  ];
  for (const [sku, name, unit, price] of desk) add(product(sku, name, unit, price));

  // Furniture.
  const furniture: [string, string, number][] = [
    ['OF-CHAIR-ERGO-2', 'Ergonomic office chair, mesh back', 189],
    ['OF-CHAIR-ERGO-3', 'Ergonomic office chair, mesh back, headrest', 249],
    ['OF-CHAIR-TASK', 'Task chair, fabric, black', 99],
    ['OF-CHAIR-VISIT', 'Visitor chair, stackable', 59],
    ['OF-CHAIR-STOOL', 'Drafting stool, adjustable', 129],
    ['OF-CHAIR-EXEC', 'Executive chair, leather', 349],
    ['OF-DESK-SIT-140', 'Sit-stand desk 140 × 80 cm, electric', 449],
    ['OF-DESK-SIT-160', 'Sit-stand desk 160 × 80 cm, electric', 489],
    ['OF-DESK-120', 'Office desk 120 × 80 cm, white', 189],
    ['OF-DESK-140', 'Office desk 140 × 80 cm, white', 209],
    ['OF-DESK-160', 'Office desk 160 × 80 cm, white', 229],
    ['OF-DESK-180', 'Office desk 180 × 80 cm, oak', 279],
    ['OF-TABLE-MEET-6', 'Meeting table for 6, 180 × 90 cm', 399],
    ['OF-TABLE-MEET-10', 'Meeting table for 10, 300 × 120 cm', 799],
    ['OF-CAB-PED-3', 'Mobile pedestal, 3 drawers, lockable', 159],
    ['OF-CAB-FILE-4', 'Filing cabinet, 4 drawers, A4', 299],
    ['OF-CAB-TALL', 'Tall cupboard with doors, 200 cm', 349],
    ['OF-CAB-LOCKER-6', 'Locker, 6 compartments', 279],
    ['OF-SHELF-80', 'Bookshelf 80 cm, 5 shelves', 129],
    ['OF-ARM-MON-1', 'Monitor arm, single', 69],
    ['OF-ARM-MON-2', 'Monitor arm, dual', 109],
    ['OF-FOOT-REST', 'Footrest, adjustable', 34],
    ['OF-LAMP-LED', 'LED desk lamp', 39],
    ['OF-PANEL-160', 'Desk divider panel 160 cm, acoustic', 149],
    ['OF-MAT-CHAIR', 'Chair mat for carpet, 120 × 90 cm', 45],
  ];
  for (const [sku, name, price] of furniture) add(product(sku, name, 'piece', price));
  return out;
}

export function officeTenant(): SeedTenant {
  const products = catalog();
  const rnd = prng(4404);
  const stock = products.map((p) => {
    let qty = Math.round(5 + rnd() * (p.priceCents > 10_000 ? 20 : 600));
    if (p.sku === 'OF-TON-HP-26A') qty = 0;
    if (p.sku === 'OF-CHAIR-ERGO-2') qty = 3;
    if (p.sku === 'OF-TON-HP-59A') qty = 14;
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
      id: 'office',
      name: 'Officeline Supplies',
      niche: 'office',
      settings: {
        provider: 'anthropic',
        models: DEFAULT_MODELS,
        maxSteps: 12,
        maxCostUsd: 0.1,
        inboxAddress: 'office@orders.asdat.dev',
        orderPrefix: 'OL',
      },
    },
    priceLists: [
      { id: 'pl_office_std', name: 'Standard', discount: 0 },
      { id: 'pl_office_key', name: 'Key accounts', discount: 0.08 },
    ],
    customers: [
      c(
        'LL-0019',
        'Lumen Legal LLP',
        'lumenlegal.example',
        'office',
        '14 Harbour Street, Zagreb',
        5000,
        1200,
        'pl_office_key',
      ),
      c(
        'HC-0102',
        'Harbor Coworking',
        'harborcowork.example',
        'ops',
        '2 Pier Road, Rijeka',
        2000,
        1150,
        'pl_office_std',
      ),
      c(
        'BD-0044',
        'Brightway Dental',
        'brightwaydental.example',
        'praxis',
        'Lindenstraße 8, Graz',
        3000,
        400,
        'pl_office_std',
      ),
      c(
        'NA-0311',
        'Northwind Accounting',
        'northwind-acc.example',
        'admin',
        '5 Mill Lane, Ljubljana',
        8000,
        2600,
        'pl_office_key',
      ),
      c(
        'PS-0056',
        'Pinecrest Primary School',
        'pinecrest-school.example',
        'bursar',
        '1 School Square, Split',
        4000,
        0,
        'pl_office_std',
      ),
      c('VT-0128', 'Vela Travel', 'velatravel.example', 'team', '33 Riva, Zadar', 1500, 300, 'pl_office_std'),
    ],
    products,
    stock,
  };
}
