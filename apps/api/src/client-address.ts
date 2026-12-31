import { BlockList, isIP } from 'node:net';

/**
 * Who is calling: the address rate limits, abuse blocks and Better Auth's
 * sign-in limits key on.
 *
 * Forwarding headers are written by whoever sends the request, so they are
 * believed only when the direct peer (the TCP connection) is one of the
 * operator's own proxies, listed in TRUSTED_PROXIES. The X-Forwarded-For
 * chain is then walked right to left, skipping trusted proxies; the first
 * address that is not one of them is the client. With no trusted proxies
 * the client is simply the peer, and forwarding headers are ignored.
 *
 * IPv6 clients are keyed by their /64 network, since one household or phone
 * usually holds a whole /64 and could otherwise rotate addresses freely.
 */

export interface TrustedProxies {
  list: BlockList;
  size: number;
}

/** Parses `TRUSTED_PROXIES`: comma-separated addresses or CIDR ranges (IPv4 or IPv6). */
export function parseTrustedProxies(spec: string | undefined): TrustedProxies {
  const list = new BlockList();
  let size = 0;
  for (const raw of (spec ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [addr, prefixText] = raw.split('/') as [string, string | undefined];
    const family = isIP(addr);
    if (family === 0) throw new Error(`TRUSTED_PROXIES: "${raw}" is not an IP address or CIDR range`);
    const type = family === 4 ? 'ipv4' : 'ipv6';
    if (prefixText === undefined) {
      list.addAddress(addr, type);
    } else {
      const prefix = Number(prefixText);
      const max = family === 4 ? 32 : 128;
      if (!Number.isInteger(prefix) || prefix < 0 || prefix > max) throw new Error(`TRUSTED_PROXIES: bad prefix in "${raw}"`);
      list.addSubnet(addr, prefix, type);
    }
    size += 1;
  }
  return { list, size };
}

/** Strips brackets, zone ids and the IPv4-mapped prefix; null if not an IP address. */
export function cleanAddress(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let a = raw.trim();
  if (a.startsWith('[')) a = a.slice(1, a.indexOf(']') > 0 ? a.indexOf(']') : undefined);
  const zone = a.indexOf('%');
  if (zone > 0) a = a.slice(0, zone);
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a);
  if (mapped) a = mapped[1]!;
  return isIP(a) ? a.toLowerCase() : null;
}

function isTrusted(addr: string, trusted: TrustedProxies): boolean {
  if (trusted.size === 0) return false;
  return trusted.list.check(addr, isIP(addr) === 4 ? 'ipv4' : 'ipv6');
}

/**
 * The client's address, or `unknown` when the peer address is not available
 * (in-process test requests).
 */
export function resolveClientAddress(peer: string | null | undefined, forwardedFor: string | null | undefined, trusted: TrustedProxies): string {
  const direct = cleanAddress(peer);
  if (!direct) return 'unknown';
  if (!isTrusted(direct, trusted) || !forwardedFor) return direct;
  const chain = forwardedFor.split(',');
  for (let i = chain.length - 1; i >= 0; i--) {
    const hop = cleanAddress(chain[i]);
    // A malformed entry means the chain cannot be trusted beyond this point.
    if (!hop) return direct;
    if (!isTrusted(hop, trusted)) return hop;
  }
  // Every hop is a trusted proxy (an internal health check, say).
  return direct;
}

/** The key rate limits use: IPv4 as is, IPv6 reduced to its /64 network. */
export function limitKeyFor(address: string): string {
  if (isIP(address) !== 6) return address;
  const [head, tail = ''] = address.split('::') as [string, string | undefined];
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = address.includes('::') ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left;
  return `${groups
    .slice(0, 4)
    .map((g) => g.padStart(4, '0'))
    .join(':')}::/64`;
}

/** The request header that carries the verified client address to Better Auth (see auth.ts). */
export const VERIFIED_CLIENT_HEADER = 'x-astro-client-ip';

/**
 * A copy of the request for Better Auth whose only address header is the
 * verified client address; a value the client sent in that header is
 * replaced (or removed when the address is unknown).
 */
export function withVerifiedClientAddress(req: Request, address: string): Request {
  const headers = new Headers(req.headers);
  if (isIP(address)) headers.set(VERIFIED_CLIENT_HEADER, address);
  else headers.delete(VERIFIED_CLIENT_HEADER);
  return new Request(req, { headers });
}
