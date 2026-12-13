import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { createAspRegisterSource, findXlsxLinks, pickCompanyLink } from "./asp-register-source";

const PAGE = "https://www.asp.gov.md/ro/date-deschise/date-statistice/company";
const HOSTS = ["www.asp.gov.md"];
const dir = mkdtempSync(join(tmpdir(), "asp-src-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("rest of the file")]);

type Route = { status?: number; body?: Buffer | string; headers?: Record<string, string> };

function fakeFetch(routes: Record<string, Route>) {
  const calls: string[] = [];
  const fn = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    const route = routes[url];
    if (!route) return new Response("not found", { status: 404 });
    const body = init?.method === "HEAD" ? null : (route.body ?? "");
    return new Response(body as BodyInit | null, {
      status: route.status ?? 200,
      headers: route.headers,
    });
  }) as typeof fetch;
  return { fn, calls };
}

describe("findXlsxLinks and pickCompanyLink", () => {
  it("resolves relative links and ignores other hosts and schemes", () => {
    const html = `
      <a href="/files/company_07.12.2026.xlsx">Company</a>
      <a href="https://evil.example/company.xlsx">x</a>
      <a href="http://www.asp.gov.md/old/company.xlsx">x</a>
      <a href='/files/other.xlsx?v=1&amp;x=2'>other</a>
      <a href="/files/company_07.12.2026.xlsx">again</a>`;
    const links = findXlsxLinks(html, PAGE, HOSTS).map((l) => l.href);
    expect(links).toEqual([
      "https://www.asp.gov.md/files/company_07.12.2026.xlsx",
      "https://www.asp.gov.md/files/other.xlsx?v=1&x=2",
    ]);
    expect(pickCompanyLink(links.map((l) => new URL(l))).pathname).toBe(
      "/files/company_07.12.2026.xlsx",
    );
  });

  it("takes a single unnamed link, and refuses none or several unnamed ones", () => {
    const one = [new URL("https://www.asp.gov.md/a.xlsx")];
    expect(pickCompanyLink(one).href).toBe(one[0]!.href);
    expect(() => pickCompanyLink([])).toThrow(/no company file/);
    expect(() => pickCompanyLink([...one, new URL("https://www.asp.gov.md/b.xlsx")])).toThrow();
  });
});

describe("createAspRegisterSource", () => {
  const file = "https://www.asp.gov.md/files/company.xlsx";

  it("refuses a page URL on another host", () => {
    expect(() =>
      createAspRegisterSource({ pageUrl: "https://evil.example/", allowedHosts: HOSTS }),
    ).toThrow(/host not allowed/);
  });

  it("finds the newest file with its HEAD headers", async () => {
    const { fn } = fakeFetch({
      [PAGE]: { body: `<a href="/files/company.xlsx">x</a>` },
      [file]: {
        headers: {
          etag: '"abc"',
          "last-modified": "Mon, 07 Dec 2026 06:00:00 GMT",
          "content-length": "123",
        },
      },
    });
    const source = createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: fn });
    expect(await source.latest()).toEqual({
      url: file,
      etag: '"abc"',
      lastModified: "Mon, 07 Dec 2026 06:00:00 GMT",
      contentLength: 123,
    });
  });

  it("follows a redirect on an allowed host and refuses one to another host", async () => {
    const ok = fakeFetch({
      [PAGE]: { status: 302, headers: { location: "/ro/new-page" } },
      "https://www.asp.gov.md/ro/new-page": { body: `<a href="/files/company.xlsx">x</a>` },
      [file]: {},
    });
    const source = createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: ok.fn });
    expect((await source.latest()).url).toBe(file);

    const bad = fakeFetch({
      [PAGE]: { status: 301, headers: { location: "https://169.254.169.254/" } },
    });
    const evil = createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: bad.fn });
    await expect(evil.latest()).rejects.toThrow(/host not allowed/);
    expect(bad.calls).toEqual([`GET ${PAGE}`]);
  });

  it("refuses too many redirects, an error status and a page over the cap", async () => {
    const loop = fakeFetch({ [PAGE]: { status: 302, headers: { location: PAGE } } });
    await expect(
      createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: loop.fn }).latest(),
    ).rejects.toThrow(/too many redirects/);
    const down = fakeFetch({ [PAGE]: { status: 503 } });
    await expect(
      createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: down.fn }).latest(),
    ).rejects.toThrow(/503/);
    const big = fakeFetch({ [PAGE]: { body: "x".repeat(5000) } });
    await expect(
      createAspRegisterSource({
        pageUrl: PAGE,
        allowedHosts: HOSTS,
        fetch: big.fn,
        maxPageBytes: 1000,
      }).latest(),
    ).rejects.toThrow(/page too large/);
  });

  it("downloads to disk with its sha256", async () => {
    const { fn } = fakeFetch({ [file]: { body: ZIP, headers: { "content-type": XLSX_TYPE } } });
    const source = createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: fn });
    const to = join(dir, "ok.xlsx");
    const result = await source.download(
      { url: file, etag: null, lastModified: null, contentLength: null },
      to,
    );
    expect(result).toEqual({
      sha256: createHash("sha256").update(ZIP).digest("hex"),
      bytes: ZIP.length,
    });
    expect(readFileSync(to)).toEqual(ZIP);
  });

  it("refuses a file that is not a zip, one over the cap, and a URL on another host", async () => {
    const { fn } = fakeFetch({
      [file]: {
        body: "<html>error</html>",
        headers: { "content-type": "application/octet-stream" },
      },
    });
    const source = createAspRegisterSource({
      pageUrl: PAGE,
      allowedHosts: HOSTS,
      fetch: fn,
      maxFileBytes: 10,
    });
    const info = { url: file, etag: null, lastModified: null, contentLength: null };
    await expect(source.download(info, join(dir, "big.xlsx"))).rejects.toThrow(/too large/);
    await expect(
      source.download({ ...info, contentLength: 999 }, join(dir, "x.xlsx")),
    ).rejects.toThrow(/too large/);
    const html = createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: fn });
    await expect(html.download(info, join(dir, "html.xlsx"))).rejects.toThrow(/not an xlsx/);
    await expect(
      source.download({ ...info, url: "https://evil.example/company.xlsx" }, join(dir, "e.xlsx")),
    ).rejects.toThrow(/host not allowed/);
    expect(existsSync(join(dir, "e.xlsx"))).toBe(false);
  });

  it("refuses a download whose Content-Type is not xlsx or octet-stream", async () => {
    for (const type of ["text/html; charset=utf-8", undefined]) {
      const { fn } = fakeFetch({
        [file]: { body: ZIP, headers: type ? { "content-type": type } : {} },
      });
      const source = createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: fn });
      await expect(
        source.download(
          { url: file, etag: null, lastModified: null, contentLength: null },
          join(dir, `type-${type ? "html" : "none"}.xlsx`),
        ),
      ).rejects.toThrow(/content type/);
    }
    const octet = fakeFetch({
      [file]: { body: ZIP, headers: { "content-type": "application/octet-stream" } },
    });
    const source = createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: octet.fn });
    await expect(
      source.download(
        { url: file, etag: null, lastModified: null, contentLength: null },
        join(dir, "octet.xlsx"),
      ),
    ).resolves.toMatchObject({ bytes: ZIP.length });
  });

  it("cancels the bodies of redirect and HEAD responses", async () => {
    const cancelled: string[] = [];
    const tracked = (label: string) =>
      new ReadableStream({
        pull(controller) {
          controller.enqueue(new TextEncoder().encode("x"));
        },
        cancel() {
          cancelled.push(label);
        },
      });
    const fn = (async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === PAGE)
        return new Response(tracked("redirect"), {
          status: 302,
          headers: { location: "/ro/new-page" },
        });
      if (url.endsWith("/ro/new-page")) return new Response(`<a href="/files/company.xlsx">x</a>`);
      if (init?.method === "HEAD") return new Response(tracked("head"), { status: 200 });
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
    const source = createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: fn });
    expect((await source.latest()).url).toBe(file);
    expect(cancelled).toEqual(["redirect", "head"]);
  });

  it("rejects when the file can't be written", async () => {
    const { fn } = fakeFetch({ [file]: { body: ZIP, headers: { "content-type": XLSX_TYPE } } });
    const source = createAspRegisterSource({ pageUrl: PAGE, allowedHosts: HOSTS, fetch: fn });
    await expect(
      source.download(
        { url: file, etag: null, lastModified: null, contentLength: null },
        join(dir, "no-such-dir", "x.xlsx"),
      ),
    ).rejects.toThrow(/ENOENT/);
  });
});
