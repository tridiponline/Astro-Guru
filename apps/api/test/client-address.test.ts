import { describe, expect, it } from 'vitest';
import { cleanAddress, limitKeyFor, parseTrustedProxies, resolveClientAddress } from '../src/client-address';

describe('client address', () => {
  const none = parseTrustedProxies('');
  const proxies = parseTrustedProxies('10.0.0.0/24, 2001:db8::1');

  it('ignores forwarding headers when no proxy is trusted (they are client-controlled)', () => {
    expect(resolveClientAddress('203.0.113.9', '1.2.3.4', none)).toBe('203.0.113.9');
    expect(resolveClientAddress('203.0.113.9', undefined, none)).toBe('203.0.113.9');
  });

  it('ignores forwarding headers from a peer that is not a trusted proxy', () => {
    expect(resolveClientAddress('198.51.100.20', '1.2.3.4', proxies)).toBe('198.51.100.20');
  });

  it('takes the rightmost untrusted hop behind trusted proxies, so a spoofed left entry has no effect', () => {
    // The client sent "1.2.3.4" itself; the proxy appended the real peer.
    expect(resolveClientAddress('10.0.0.5', '1.2.3.4, 198.51.100.7', proxies)).toBe('198.51.100.7');
    expect(resolveClientAddress('10.0.0.5', '198.51.100.7, 10.0.0.9', proxies)).toBe('198.51.100.7');
    expect(resolveClientAddress('2001:db8::1', '2001:db8:aa::5', proxies)).toBe('2001:db8:aa::5');
    expect(resolveClientAddress('::ffff:10.0.0.5', '198.51.100.7', proxies)).toBe('198.51.100.7');
  });

  it('stops at a malformed hop and falls back to the peer', () => {
    expect(resolveClientAddress('10.0.0.5', 'not-an-ip, 10.0.0.9', proxies)).toBe('10.0.0.5');
    expect(resolveClientAddress('10.0.0.5', '198.51.100.7, garbage', proxies)).toBe('10.0.0.5');
  });

  it('is unknown without a peer address', () => {
    expect(resolveClientAddress(undefined, '1.2.3.4', proxies)).toBe('unknown');
    expect(resolveClientAddress('nonsense', undefined, none)).toBe('unknown');
  });

  it('keys IPv6 clients by their /64 network', () => {
    expect(limitKeyFor('2001:db8:abcd:12:1:2:3:4')).toBe('2001:0db8:abcd:0012::/64');
    expect(limitKeyFor('2001:db8:abcd:12::99')).toBe(limitKeyFor('2001:db8:abcd:12:ffff::1'));
    expect(limitKeyFor('2001:db8::5')).toBe('2001:0db8:0000:0000::/64');
    expect(limitKeyFor('203.0.113.9')).toBe('203.0.113.9');
  });

  it('normalizes address notation', () => {
    expect(cleanAddress('[2001:DB8::1]')).toBe('2001:db8::1');
    expect(cleanAddress('fe80::1%eth0')).toBe('fe80::1');
    expect(cleanAddress('::ffff:192.0.2.1')).toBe('192.0.2.1');
    expect(cleanAddress(' 192.0.2.1 ')).toBe('192.0.2.1');
    expect(cleanAddress('192.0.2.1:443')).toBeNull();
  });

  it('rejects a bad TRUSTED_PROXIES value at startup', () => {
    expect(() => parseTrustedProxies('10.0.0.0/33')).toThrow(/bad prefix/);
    expect(() => parseTrustedProxies('proxy.internal')).toThrow(/not an IP/);
  });
});
