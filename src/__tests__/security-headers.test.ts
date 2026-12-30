/**
 * @jest-environment node
 *
 * The headers next.config.ts sends with every answer. That they reach a real response is checked in CI's
 * npm-package and docker jobs, with curl.
 */
import nextConfig, { securityHeaders } from "../../next.config";

describe("security headers", () => {
  const value = (key: string) => securityHeaders.find((h) => h.key.toLowerCase() === key)?.value;

  it("cover every path", async () => {
    expect(await nextConfig.headers?.()).toEqual([{ source: "/:path*", headers: securityHeaders }]);
  });

  it("let only this machine's pages frame the arena", () => {
    const ancestors = value("content-security-policy")?.match(/frame-ancestors ([^;]+)/)?.[1].split(" ");
    expect(ancestors).toEqual(["'self'", "http://localhost:*", "http://127.0.0.1:*"]);
  });

  it("turn off type sniffing, keep referrers on this origin, and don't name the framework", () => {
    expect(value("x-content-type-options")).toBe("nosniff");
    expect(value("referrer-policy")).toBe("same-origin");
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
