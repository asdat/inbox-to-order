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
 * Removes RFC 8601 comments (nested, with backslash escapes) and blanks the content of quoted
 * strings, so that text inside them can never be read as a result or a property. Null when a
 * quote or a comment is not closed.
 */
export function stripCommentsAndQuotes(value: string): string | null {
  let out = '';
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]!;
    if (ch === '\\' && (quoted || depth > 0)) {
      i++; // the escaped character is part of the quote or comment
      if (i >= value.length) return null;
      continue;
    }
    if (quoted) {
      if (ch === '"') {
        quoted = false;
        out += '"';
      }
      continue;
    }
    if (ch === '(') {
      depth++;
      continue;
    }
    if (depth > 0) {
      if (ch === ')') {
        depth--;
        if (depth === 0) out += ' ';
      }
      continue;
    }
    if (ch === ')') return null;
    if (ch === '"') {
      quoted = true;
      out += '"';
      continue;
    }
    out += ch;
  }
  return quoted || depth > 0 ? null : out;
}

/**
 * True when the topmost Authentication-Results header was written by our mail server and holds
 * exactly one dmarc result, which is `pass` with exactly one `header.from` equal to the From
 * domain. Headers come in message order and receiving servers prepend theirs, so a copy forged
 * lower down by the sender is never read. Anything unexpected fails closed.
 */
export function dmarcAligned(headers: { key: string; value: string }[], from: string): boolean {
  const domain = senderDomain(from);
  if (!domain) return false;
  const first = headers.find((h) => h.key.toLowerCase() === 'authentication-results');
  if (!first) return false;
  const clean = stripCommentsAndQuotes(first.value);
  if (clean === null) return false;
  const [authserv = '', ...results] = clean.split(';').map((p) => p.trim());
  if (authserv.split(/\s+/)[0]?.toLowerCase() !== TRUSTED_AUTHSERV_ID) return false;
  const dmarc = results.filter((r) => /^dmarc\s*=/i.test(r));
  if (dmarc.length !== 1) return false;
  const r = dmarc[0]!;
  if (!/^dmarc\s*=\s*pass(\s|$)/i.test(r)) return false;
  const froms = [...r.matchAll(/(?:^|\s)header\.from\s*=\s*(\S*)/gi)].map((m) => m[1]!.toLowerCase());
  return froms.length === 1 && froms[0] === domain;
}
