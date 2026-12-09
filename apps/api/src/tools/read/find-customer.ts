import { z } from 'zod';
import * as customers from '../../db/customers';
import { defineTool } from '../define';

const FREE_MAIL = new Set([
  'gmail.com',
  'outlook.com',
  'hotmail.com',
  'yahoo.com',
  'icloud.com',
  'gmx.de',
  'gmx.net',
  'web.de',
  't-online.de',
  'net.hr',
  'gmail.hr',
  'proton.me',
  'protonmail.com',
]);

export const findCustomer = defineTool({
  name: 'findCustomer',
  description:
    'Find the customer account by sender email domain, customer number, or company name. Returns matches with a score.',
  level: 'read',
  input: z.strictObject({
    email: z.string().nullable().default(null),
    name: z.string().nullable().default(null),
    customerNumber: z.string().nullable().default(null),
  }),
  output: z.object({
    matches: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        customerNumber: z.string(),
        matchedBy: z.enum(['domain', 'number', 'name']),
        score: z.number(),
      }),
    ),
  }),
  async handler(i, { scope }) {
    const out = new Map<
      string,
      {
        id: string;
        name: string;
        customerNumber: string;
        matchedBy: 'domain' | 'number' | 'name';
        score: number;
      }
    >();
    const add = (c: customers.Customer, matchedBy: 'domain' | 'number' | 'name', score: number) => {
      if (!out.has(c.id))
        out.set(c.id, { id: c.id, name: c.name, customerNumber: c.customerNumber, matchedBy, score });
    };
    const domain = i.email?.split('@')[1]?.toLowerCase();
    if (domain && !FREE_MAIL.has(domain))
      for (const c of await customers.findByEmailDomain(scope, domain)) add(c, 'domain', 1);
    if (i.customerNumber) {
      const c = await customers.byNumber(scope, i.customerNumber.trim());
      if (c) add(c, 'number', 1);
    }
    if (i.name && i.name.trim().length >= 3) {
      const word = i.name.trim().split(/\s+/)[0]!;
      for (const c of await customers.search(scope, word, 5)) add(c, 'name', 0.6);
    }
    return { matches: [...out.values()] };
  },
});
