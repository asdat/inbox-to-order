import { describe, expect, it } from 'vitest';
import { dmarcAligned, senderDomain, TRUSTED_AUTHSERV_ID } from '../../src/intake/sender';

const ar = (value: string) => ({ key: 'authentication-results', value });
const from = 'office@lumenlegal.example';

describe('senderDomain', () => {
  it('returns the lower-cased domain of a plain address', () => {
    expect(senderDomain(' Office@LumenLegal.example ')).toBe('lumenlegal.example');
  });
  it.each([
    '',
    'nobody',
    '@lumenlegal.example',
    'a@b@lumenlegal.example',
    '"a@b"@lumenlegal.example',
    'Name <a@lumenlegal.example>',
    'a@lumenlegal.example (comment)',
    'a@localhost',
    'a@[127.0.0.1]',
  ])('refuses %j', (a) => expect(senderDomain(a)).toBeNull());
});

describe('dmarcAligned', () => {
  it('accepts a dmarc pass for the From domain from our mail server', () => {
    const h = [
      ar(
        `${TRUSTED_AUTHSERV_ID}; dkim=pass header.d=lumenlegal.example; dmarc=pass header.from=lumenlegal.example`,
      ),
    ];
    expect(dmarcAligned(h, from)).toBe(true);
  });
  it('refuses a pass for another domain, a fail, or a missing header', () => {
    expect(dmarcAligned([ar(`${TRUSTED_AUTHSERV_ID}; dmarc=pass header.from=attacker.example`)], from)).toBe(
      false,
    );
    expect(
      dmarcAligned([ar(`${TRUSTED_AUTHSERV_ID}; dmarc=fail header.from=lumenlegal.example`)], from),
    ).toBe(false);
    expect(dmarcAligned([], from)).toBe(false);
  });
  it('refuses a header written by another server', () => {
    expect(dmarcAligned([ar('mx.attacker.example; dmarc=pass header.from=lumenlegal.example')], from)).toBe(
      false,
    );
  });
  it('reads only the topmost header, so a copy forged lower down by the sender is ignored', () => {
    const h = [
      ar(`${TRUSTED_AUTHSERV_ID}; dmarc=fail header.from=lumenlegal.example`),
      ar(`${TRUSTED_AUTHSERV_ID}; dmarc=pass header.from=lumenlegal.example`),
    ];
    expect(dmarcAligned(h, from)).toBe(false);
  });
  it('refuses an unparseable From', () => {
    const h = [ar(`${TRUSTED_AUTHSERV_ID}; dmarc=pass header.from=lumenlegal.example`)];
    expect(dmarcAligned(h, 'x@attacker.example@lumenlegal.example')).toBe(false);
  });
});
