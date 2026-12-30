import { buildCsp, CALL_ORIGINS, newNonce } from "./csp";
import { safeNextPath, withLocalePrefix } from "./safe-next";

describe("safeNextPath", () => {
  // An encoded backslash stays encoded: browsers don't read it as a separator.
  it.each(["/ro", "/ru/admin/users?tab=2", "/en/elevators#top", "/%5Cevil"])("keeps %s", (path) => {
    expect(safeNextPath(path, "/ro")).toBe(path);
  });

  it.each([
    "//evil.example",
    "/\\evil.example",
    "https://evil.example/ro",
    "javascript:alert(1)",
    "/a/..//evil.example",
    "/.//evil.example",
    "/ro/%2e%2e//evil",
    "/ro/../..//evil.example/x",
    "ro/admin",
    "/ro\n/evil",
    "",
    null,
    undefined,
    "/" + "a".repeat(2001),
  ])("refuses %s", (value) => {
    expect(safeNextPath(value, "/ro")).toBe("/ro");
  });
});

describe("buildCsp", () => {
  it("allows scripts only with the nonce", () => {
    const nonce = newNonce();
    const csp = buildCsp(nonce, { dev: false });
    expect(csp).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  it("adds eval and websockets only in development", () => {
    const csp = buildCsp(newNonce(), { dev: true });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain(`connect-src 'self' ${CALL_ORIGINS.join(" ")} ws:`);
  });

  it("allows the storage origin for uploads, photos and videos, and nothing else", () => {
    const csp = buildCsp(newNonce(), {
      dev: false,
      filesOrigin: "https://files.example.test:9000/some/path",
    });
    expect(csp).toContain("img-src 'self' data: blob: https://files.example.test:9000;");
    expect(csp).toContain("media-src 'self' blob: https://files.example.test:9000;");
    expect(csp).toContain(
      `connect-src 'self' https://files.example.test:9000 ${CALL_ORIGINS.join(" ")};`,
    );
    for (const bad of ["javascript:alert(1)", "not a url", "https://x.test; script-src *"]) {
      const plain = buildCsp(newNonce(), { dev: false, filesOrigin: bad });
      expect(plain).toContain(`connect-src 'self' ${CALL_ORIGINS.join(" ")};`);
      expect(plain).not.toContain("script-src *");
    }
  });

  it("lets a call to the secretary reach the voice line, and only through connect-src", () => {
    const csp = buildCsp(newNonce(), { dev: false });
    const allowing = csp.split("; ").filter((d) => d.includes("elevenlabs"));
    expect(allowing).toHaveLength(1);
    expect(allowing[0]).toMatch(/^connect-src /);
    expect(CALL_ORIGINS.every((o) => /^(https|wss):\/\/[a-z.]+\.elevenlabs\.io$/.test(o))).toBe(
      true,
    );
  });

  it("runs workers only from our own origin", () => {
    const csp = buildCsp(newNonce(), { dev: false });
    expect(csp).toContain("worker-src 'self';");
  });

  it("allows the map origins for tiles, label fonts and icons, and only valid origins", () => {
    const csp = buildCsp(newNonce(), {
      dev: false,
      filesOrigin: "https://files.example.test",
      mapOrigins: [
        "https://tiles.example.test",
        "javascript:alert(1)",
        "https://x.test; script-src *",
      ],
    });
    expect(csp).toContain(
      "img-src 'self' data: blob: https://files.example.test https://tiles.example.test;",
    );
    expect(csp).toContain(
      `connect-src 'self' https://files.example.test https://tiles.example.test ${CALL_ORIGINS.join(" ")};`,
    );
    expect(csp).not.toContain("javascript:");
    expect(csp).not.toContain("script-src *");
    expect(csp).toContain("media-src 'self' blob: https://files.example.test;");
  });

  it("refuses a nonce that could break out of the header", () => {
    expect(() => buildCsp("abc'; script-src *", { dev: false })).toThrow();
  });

  it("makes a different nonce each time", () => {
    expect(newNonce()).not.toBe(newNonce());
  });
});

describe("withLocalePrefix", () => {
  it("swaps the leading locale segment and keeps the rest", () => {
    expect(withLocalePrefix("/ro/admin/users?q=a#x", "ru")).toBe("/ru/admin/users?q=a#x");
    expect(withLocalePrefix("/en", "ro")).toBe("/ro");
    expect(withLocalePrefix("/ru?x=1", "en")).toBe("/en?x=1");
  });

  it("leaves paths without a locale segment, and look-alike segments, as they are", () => {
    expect(withLocalePrefix("/api/v1/x", "ru")).toBe("/api/v1/x");
    expect(withLocalePrefix("/romania", "en")).toBe("/romania");
    expect(withLocalePrefix("/", "ru")).toBe("/");
  });
});
