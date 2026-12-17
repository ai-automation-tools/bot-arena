import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import { BlockList, isIP } from "node:net";

/**
 * The webhook SSRF guard. A webhook seat makes the arena POST to whatever URL the match names. On your
 * own machine that's your own agent on `localhost`, but on an arena served to other machines anyone with
 * the key could aim it at this machine's own services, the LAN or a cloud metadata address. So there the
 * arena only calls public addresses: it checks every address a host name resolves to, at connect time
 * (so a DNS answer that changes between the check and the call can't slip through), and never follows a
 * redirect.
 */

/** True when `ARENA_ALLOWED_HOSTS` names any host, i.e. the arena is served to other machines. */
export function servesOtherMachines(): boolean {
  return (process.env.ARENA_ALLOWED_HOSTS ?? "").split(",").some((h) => h.trim());
}

/** `ARENA_WEBHOOK_GUARD=on|off` decides; unset, the guard is on exactly when the arena serves other machines. */
export function webhookGuardOn(): boolean {
  const setting = (process.env.ARENA_WEBHOOK_GUARD ?? "").trim().toLowerCase();
  if (setting === "on") return true;
  if (setting === "off") return false;
  return servesOtherMachines();
}

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // RFC 1918
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata
  ["172.16.0.0", 12], // RFC 1918
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.168.0.0", 16], // RFC 1918
  ["198.18.0.0", 15], // benchmarking
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, broadcast
] as const) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) blocked.addSubnet(net, prefix, "ipv6");

/**
 * The IPv4 address inside an IPv4-mapped (`::ffff:a.b.c.d`) or NAT64 (`64:ff9b::a.b.c.d`) IPv6 address,
 * in either the dotted or the hex form (`::ffff:7f00:1`). Checked as IPv4, since that's where it goes.
 */
function embeddedIPv4(v6: string): string | null {
  const m = /^(?:::ffff:|64:ff9b::)(.+)$/i.exec(v6);
  if (!m) return null;
  if (isIP(m[1]) === 4) return m[1];
  const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(m[1]);
  if (!hex) return null;
  const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

/** True for a loopback, link-local, private-network or other non-public IP address. */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  if (family === 4) return blocked.check(address, "ipv4");
  const v4 = embeddedIPv4(address);
  return v4 ? blocked.check(v4, "ipv4") : blocked.check(address, "ipv6");
}

export class PrivateWebhookAddressError extends Error {
  constructor(host: string, address?: string) {
    const where = address && address !== host ? `${host} (${address})` : host;
    super(
      `Webhook address ${where} is on this machine or a private network, and an arena served to other machines ` +
        "only calls public addresses (set ARENA_WEBHOOK_GUARD=off to allow it)",
    );
    this.name = "PrivateWebhookAddressError";
  }
}

/** The URL's host without IPv6 brackets. */
function hostOf(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

/**
 * The check that needs no DNS: an IP-literal host or a `localhost` name. Runs when a match starts, so an
 * obvious private address is refused up front rather than forfeiting the game on the first turn, and
 * before each call, because a socket to an IP literal never calls `lookup`.
 */
export function refuseObviouslyPrivate(url: URL): void {
  const host = hostOf(url);
  if (host === "localhost" || host.endsWith(".localhost") || isPrivateAddress(host)) {
    throw new PrivateWebhookAddressError(host);
  }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/**
 * A drop-in for `dns.lookup` on the socket: resolves as usual, then refuses the connection if any address
 * the name resolves to is private. Node calls it with `all: true` when it tries several addresses.
 */
export function guardedLookup(hostname: string, options: LookupOptions, callback: LookupCallback): void {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "");
    const bad = addresses.find((a) => isPrivateAddress(a.address));
    if (bad) return callback(new PrivateWebhookAddressError(hostname, bad.address), "");
    if (options.all) return callback(null, addresses);
    const first = addresses[0];
    callback(null, first.address, first.family);
  });
}
