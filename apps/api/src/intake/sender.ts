/**
 * Sender checks. Everything in an email is attacker-controlled, including its From header, so a
 * sender only counts as the customer when its domain is authenticated and on the customer's list.
 */

/** authserv-id of the Authentication-Results header Cloudflare Email Routing adds on receipt. */
export const TRUSTED_AUTHSERV_ID = 'mx.cloudflare.net';

/**
 * The domain of a bare address, or null when the address is not one plain `local@domain`:
 * several `@`, quoted or commented local parts, display names and spaces are all refused, so no
 * two parsers can disagree on which domain it names.
 */
export function senderDomain(address: string | null | undefined): string | null {
  const a = (address ?? '').trim();
  if (!a || /[\s<>"(),;:\\[\]]/.test(a)) return null;
  const at = a.lastIndexOf('@');
  if (at <= 0 || a.indexOf('@') !== at) return null;
  const domain = a.slice(at + 1).toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) return null;
  return domain;
}

/**
 * True when the topmost Authentication-Results header was written by our mail server and reports
 * `dmarc=pass` for the same domain as the From address. Headers come in message order; receiving
 * servers prepend theirs, so a copy forged lower down by the sender is never read.
 */
export function dmarcAligned(headers: { key: string; value: string }[], from: string): boolean {
  const domain = senderDomain(from);
  if (!domain) return false;
  const first = headers.find((h) => h.key.toLowerCase() === 'authentication-results');
  if (!first) return false;
  const [authserv = '', ...results] = first.value.split(';').map((p) => p.trim());
  if (authserv.split(/\s+/)[0]?.toLowerCase() !== TRUSTED_AUTHSERV_ID) return false;
  return results.some((r) => {
    if (!/^dmarc\s*=\s*pass\b/i.test(r)) return false;
    const m = /\bheader\.from\s*=\s*([^\s;]+)/i.exec(r);
    return m?.[1]?.toLowerCase() === domain;
  });
}
