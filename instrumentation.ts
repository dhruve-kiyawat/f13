/** Node fetch on some Windows/IPv6 networks stalls on IPv6 first; prefer IPv4 for upstream APIs. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const dns = await import('node:dns');
  const net = await import('node:net');
  dns.setDefaultResultOrder('ipv4first');
  net.setDefaultAutoSelectFamilyAttemptTimeout?.(2000);
}
