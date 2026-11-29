import type { DraftLine, Language } from '@ito/shared';

const eur = (cents: number, locale: string) =>
  new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(cents / 100);

const T = {
  en: {
    locale: 'en-GB',
    subject: (n: string) => `Order confirmation ${n}`,
    hello: (name: string) => `Dear ${name},`,
    intro: (n: string) => `thank you for your order. We have registered it as ${n}:`,
    total: 'Total (excl. VAT)',
    outro: 'We will confirm the delivery date separately.',
    bye: 'Kind regards',
  },
  hr: {
    locale: 'hr-HR',
    subject: (n: string) => `Potvrda narudžbe ${n}`,
    hello: (name: string) => `Poštovani, ${name},`,
    intro: (n: string) => `hvala na narudžbi. Zaprimili smo je pod brojem ${n}:`,
    total: 'Ukupno (bez PDV-a)',
    outro: 'Datum isporuke potvrdit ćemo zasebno.',
    bye: 'Srdačan pozdrav',
  },
  de: {
    locale: 'de-DE',
    subject: (n: string) => `Auftragsbestätigung ${n}`,
    hello: (name: string) => `Sehr geehrte Damen und Herren von ${name},`,
    intro: (n: string) => `vielen Dank für Ihre Bestellung. Wir haben sie unter der Nummer ${n} erfasst:`,
    total: 'Summe (netto)',
    outro: 'Den Liefertermin bestätigen wir gesondert.',
    bye: 'Mit freundlichen Grüßen',
  },
};

/** The confirmation email draft, in the language the customer wrote in (English otherwise). */
export function renderReply(
  lang: Language,
  order: { number: string; totalCents: number },
  customer: { name: string },
  lines: DraftLine[],
  tenantName: string,
): { subject: string; body: string } {
  const t = lang === 'hr' || lang === 'de' ? T[lang] : T.en;
  const rows = lines.map(
    (l) =>
      `- ${l.qty} ${l.unit} ${l.name ?? l.raw} (${l.sku ?? '-'})${l.lineTotalCents === null ? '' : ` ${eur(l.lineTotalCents, t.locale)}`}`,
  );
  const body = [
    t.hello(customer.name),
    '',
    t.intro(order.number),
    '',
    ...rows,
    '',
    `${t.total}: ${eur(order.totalCents, t.locale)}`,
    '',
    t.outro,
    '',
    t.bye,
    tenantName,
  ].join('\n');
  return { subject: t.subject(order.number), body };
}
