// Network key for a visitor IP, used only as an input to the visit hash. Pure, so the IPv6 handling is unit-tested.

/**
 * IPv4 addresses are keyed as they are. IPv6 addresses are keyed by their /64, because one
 * client normally controls a whole /64 and privacy extensions rotate the low 64 bits, which would otherwise split one visit into several.
 */
export function networkKey(ip: string | null): string {
  if (!ip) return 'ip:unknown';
  if (!ip.includes(':')) return `ip:${ip}`;
  const halves = ip.split('::');
  if (halves.length > 2) return `ip:${ip}`;
  const head = (halves[0] ?? '').split(':').filter((g) => g !== '');
  const tail = halves.length === 2 ? (halves[1] ?? '').split(':').filter((g) => g !== '') : [];
  // An embedded IPv4 tail (for example ::ffff:192.0.2.1) fills two groups.
  const tailGroups = tail.flatMap((g) => (g.includes('.') ? ['0', '0'] : [g]));
  const missing = 8 - head.length - tailGroups.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return `ip:${ip}`;
  const groups = [...head, ...Array<string>(missing).fill('0'), ...tailGroups];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return `ip:${ip}`;
  const prefix = groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16));
  return `ip6:${prefix.join(':')}::/64`;
}
