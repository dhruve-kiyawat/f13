// Node fetch on some Windows/IPv6 networks stalls trying IPv6 first; prefer IPv4 for upstream APIs.
import dns from 'node:dns';
import net from 'node:net';

dns.setDefaultResultOrder('ipv4first');
net.setDefaultAutoSelectFamilyAttemptTimeout?.(2000);
