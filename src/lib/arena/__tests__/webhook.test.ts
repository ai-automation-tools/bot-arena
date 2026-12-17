/**
 * @jest-environment node
 *
 * Webhook seats (BA-24): the reply is read with a 64 KB cap, so a broken agent can't fill memory.
 * The SSRF guard: on an arena served to other machines a webhook only reaches public addresses, and a
 * redirect is never followed.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WEBHOOK_REPLY_LIMIT, webhookBot } from "../agents";
import { isPrivateAddress, webhookGuardOn } from "../webhook-guard";
import type { TurnView } from "../view";

let server: Server;
let url: string;
let handler: (res: import("node:http").ServerResponse) => void;
let hits = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    hits++;
    req.resume();
    req.on("end", () => handler(res));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const view = { you: "x", legalMoves: ["b2"], turnTimeoutMs: 5000 } as unknown as TurnView;
const play = () => webhookBot(url)(view, new AbortController().signal);

describe("webhook replies", () => {
  it("plays the move in a normal reply", async () => {
    handler = (res) => res.writeHead(200, { "content-type": "application/json" }).end('{"move":"b2"}');
    await expect(play()).resolves.toBe("b2");
  });

  it("refuses a 10 MB streamed reply once it passes 64 KB", async () => {
    const TEN_MB = 10 * 1024 * 1024;
    let sent = 0;
    const closed = new Promise<void>((resolve) => {
      handler = (res) => {
        res.writeHead(200, { "content-type": "application/json" }); // chunked: no content-length
        const chunk = Buffer.alloc(64 * 1024, 0x20);
        let open = true;
        res.on("close", () => {
          open = false;
          resolve();
        });
        const pump = () => {
          while (open && sent < TEN_MB) {
            sent += chunk.length;
            if (!res.write(chunk)) return void res.once("drain", pump);
          }
          res.end();
        };
        pump();
      };
    });
    await expect(play()).rejects.toThrow(`Webhook reply is over ${WEBHOOK_REPLY_LIMIT / 1024} KB`);
    await closed;
    expect(sent).toBeLessThan(TEN_MB); // the arena hung up instead of reading the rest
  });

  it("refuses a reply whose content-length is over the cap without reading it", async () => {
    handler = (res) => res.writeHead(200, { "content-length": String(WEBHOOK_REPLY_LIMIT + 1) }).end(" ".repeat(WEBHOOK_REPLY_LIMIT + 1));
    await expect(play()).rejects.toThrow("over 64 KB");
  });

  it("explains a reply that isn't JSON", async () => {
    handler = (res) => res.writeHead(200, { "content-type": "text/plain" }).end("b2");
    await expect(play()).rejects.toThrow('Webhook reply must be JSON like { "move": "e4" }');
  });
});

describe("webhook SSRF guard", () => {
  const guarded = (to: string) => webhookBot(to, true)(view, new AbortController().signal);
  const port = () => new URL(url).port;

  beforeEach(() => {
    hits = 0;
    handler = (res) => res.writeHead(200, { "content-type": "application/json" }).end('{"move":"b2"}');
  });

  it("refuses http://127.0.0.1 without sending anything", async () => {
    await expect(guarded(url)).rejects.toThrow("Webhook address 127.0.0.1 is on this machine or a private network");
    expect(hits).toBe(0);
  });

  it("refuses the cloud metadata address http://169.254.169.254", async () => {
    await expect(guarded("http://169.254.169.254/latest/meta-data/")).rejects.toThrow("Webhook address 169.254.169.254");
  });

  it("refuses a host name that resolves to loopback, at connect time", async () => {
    await expect(guarded(`http://localhost:${port()}/`)).rejects.toThrow("Webhook address localhost");
    expect(hits).toBe(0);
  });

  it("refuses IPv6 loopback and an IPv4-mapped loopback", async () => {
    await expect(guarded(`http://[::1]:${port()}/`)).rejects.toThrow("Webhook address ::1");
    await expect(guarded(`http://[::ffff:127.0.0.1]:${port()}/`)).rejects.toThrow("Webhook address ::ffff:7f00:1");
    expect(hits).toBe(0);
  });

  it.each(["http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/"])("never follows a redirect to %s", async (to) => {
    handler = (res) => res.writeHead(302, { location: to }).end();
    // unguarded, so the local test server is reachable: the redirect is still an error, not followed
    await expect(play()).rejects.toThrow("Webhook answered 302");
    expect(hits).toBe(1);
  });

  it("lets a local-only arena call its own machine", async () => {
    await expect(webhookBot(url, false)(view, new AbortController().signal)).resolves.toBe("b2");
  });

  it("knows private from public addresses", () => {
    for (const a of ["10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "100.64.0.1", "0.0.0.0", "fe80::1", "fd00::1", "::", "::ffff:10.0.0.1", "64:ff9b::a9fe:a9fe"]) {
      expect([a, isPrivateAddress(a)]).toEqual([a, true]);
    }
    for (const a of ["8.8.8.8", "172.32.0.1", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
      expect([a, isPrivateAddress(a)]).toEqual([a, false]);
    }
  });

  it("is on when the arena serves other machines, and ARENA_WEBHOOK_GUARD overrides either way", () => {
    const saved = { hosts: process.env.ARENA_ALLOWED_HOSTS, guard: process.env.ARENA_WEBHOOK_GUARD };
    try {
      delete process.env.ARENA_ALLOWED_HOSTS;
      delete process.env.ARENA_WEBHOOK_GUARD;
      expect(webhookGuardOn()).toBe(false);
      process.env.ARENA_ALLOWED_HOSTS = "arena.lan";
      expect(webhookGuardOn()).toBe(true);
      process.env.ARENA_WEBHOOK_GUARD = "off";
      expect(webhookGuardOn()).toBe(false);
      delete process.env.ARENA_ALLOWED_HOSTS;
      process.env.ARENA_WEBHOOK_GUARD = "on";
      expect(webhookGuardOn()).toBe(true);
    } finally {
      if (saved.hosts === undefined) delete process.env.ARENA_ALLOWED_HOSTS;
      else process.env.ARENA_ALLOWED_HOSTS = saved.hosts;
      if (saved.guard === undefined) delete process.env.ARENA_WEBHOOK_GUARD;
      else process.env.ARENA_WEBHOOK_GUARD = saved.guard;
    }
  });
});
