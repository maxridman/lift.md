import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { companySearch } from "../../src/app/api/v1/companydir-search";
import {
  getCompanyByIdno,
  importRegisterFile,
  normalizeCompanyName,
  searchCompanies,
} from "../../src/modules/companydir";
import { sha256File } from "../../src/modules/companydir/service/sync";
import type { ActorContext, UserActor } from "../../src/platform/actor";
import { createApiRoute } from "../../src/platform/http/api";
import { newId } from "../../src/platform/ids";
import { createLogger } from "../../src/platform/logger";
import { Forbidden } from "../../src/platform/problem";
import {
  type AspRow,
  AUGUSTELIFT,
  seededRandom,
  syntheticCompany,
  syntheticRegisterName,
  writeAspWorkbook,
} from "../factories/asp-register";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Plan m1-company-directory step 5 (ADR-062): search by IDNO and by name in
 * Latin, with a legal form, and in Cyrillic; a liquidated namesake below an
 * active one; the limit clamped; 401 and 403 on the endpoint.
 *
 * The latency benchmark runs only when asked: COMPANYDIR_BENCH_ROWS=305000
 * loads that many synthetic companies; COMPANYDIR_SAMPLE_FILE=<path> imports
 * a real register file instead (never committed). It prints p50 and p95 per
 * kind of query and checks p95 under 50 ms.
 */
const quiet = () =>
  createLogger({ level: "fatal", destination: new Writable({ write: (_c, _e, cb) => cb() }) });

function reader(userId: string, permissions: UserActor["permissions"]): UserActor {
  return { kind: "user", userId, role: "admin", permissions, requestId: newId() };
}

describeWithDb("company directory search", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let current: ActorContext | null = null;
  const dir = mkdtempSync(join(tmpdir(), "asp-search-"));

  const NAMESAKE: AspRow = {
    ...syntheticCompany(900, { "Denumirea completă": 'SRL "AUGUSTELIFT"' }),
    "Data lichidării": "01.03.2020",
  };
  const rows: AspRow[] = [
    // The liquidated namesake first in the file, so file order can't rank it.
    NAMESAKE,
    AUGUSTELIFT,
    syntheticCompany(1, { "Denumirea completă": 'SRL "AUGUSTELIFT SERVICE"' }),
    syntheticCompany(2, { "Denumirea completă": 'SRL "ALFA LIFT GRUP"' }),
    ...Array.from({ length: 40 }, (_, i) => syntheticCompany(i + 10)),
  ];

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    const userId = await createUser(db, { role: "admin" });
    admin = reader(userId, new Set(["companydir.sync", "companydir.read"]));
    const path = join(dir, "register.xlsx");
    await writeAspWorkbook(path, { rows, snapshotDate: "07.12.2026" });
    const report = await importRegisterFile(db, admin, {
      path,
      sha256: sha256File(readFileSync(path)),
      source: null,
    });
    expect(report.outcome).toBe("applied");
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  const search = (q: string, limit?: number) => searchCompanies(db, admin, { q, limit });

  it("finds AUGUSTELIFT by its IDNO and by an IDNO prefix", async () => {
    const [exact] = await search("1003600044662");
    expect(exact).toMatchObject({ idno: "1003600044662", status: "active" });
    expect(exact!.name).toContain("AUGUSTELIFT");
    const byPrefix = await search("1003 6000");
    expect(byPrefix.length).toBeGreaterThan(5);
    expect(byPrefix.map((h) => h.idno)).toEqual([...byPrefix.map((h) => h.idno)].sort());
    expect(await search("100")).toEqual([]);
  });

  it.each(["augustelift", "Augustelift SRL", "августелифт", "AUGUSTELIF"])(
    "finds the active AUGUSTELIFT first for %s",
    async (q) => {
      const hits = await search(q);
      expect(hits[0]).toMatchObject({ idno: "1003600044662", status: "active" });
    },
  );

  it("ranks a liquidated namesake below the active one", async () => {
    const hits = await search("augustelift");
    expect(hits.slice(0, 2).map((h) => h.status)).toEqual(["active", "liquidated"]);
    expect(hits[2]!.name).toContain("AUGUSTELIFT SERVICE");
  });

  it("finds a word inside a name and needs 2 characters", async () => {
    expect((await search("lift grup")).map((h) => h.name)).toContain('SRL "ALFA LIFT GRUP"');
    expect((await search("al")).length).toBeGreaterThan(0);
    expect(await search("a")).toEqual([]);
    expect(await search("  ")).toEqual([]);
  });

  it("clamps the limit to 20", async () => {
    expect(await search("test compania", 50)).toHaveLength(20);
    expect(await search("test compania", 3)).toHaveLength(3);
  });

  it("returns one company with its roles, or null", async () => {
    const detail = await getCompanyByIdno(db, admin, { idno: "1003600044662" });
    expect(detail).toMatchObject({ status: "active", snapshotDate: "2026-12-07" });
    expect(detail!.roles.map((r) => r.personName)).toContain("ZAVTUR ALEXEI");
    expect(await getCompanyByIdno(db, admin, { idno: "123" })).toBeNull();
  });

  it("refuses a reader without companydir.read", async () => {
    const other = reader(admin.userId, new Set(["register.read"]));
    await expect(searchCompanies(db, other, { q: "augustelift" })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(getCompanyByIdno(db, other, { idno: "1003600044662" })).rejects.toBeInstanceOf(
      Forbidden,
    );
  });

  describe("GET /api/v1/companydir/search", () => {
    const get = (query: string) =>
      createApiRoute({ getActor: async () => current, logger: quiet(), newRequestId: newId })(
        new Request(`http://localhost/api/v1/companydir/search${query}`),
        companySearch(db),
      );

    it("answers 401 without a session and 403 without companydir.read", async () => {
      current = null;
      const anonymous = await get("?q=augustelift");
      expect(anonymous.status).toBe(401);
      expect(anonymous.headers.get("content-type")).toContain("application/problem+json");
      current = reader(admin.userId, new Set(["register.read"]));
      const forbidden = await get("?q=augustelift");
      expect(forbidden.status).toBe(403);
      expect(await forbidden.json()).toMatchObject({ code: "forbidden" });
    });

    it("returns ranked hits, clamps the limit and refuses a bad one", async () => {
      current = admin;
      const ok = await get("?q=augustelift&limit=500");
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { items: { idno: string }[] };
      expect(body.items[0]!.idno).toBe("1003600044662");
      expect((await (await get("?q=test%20compania&limit=500")).json()).items).toHaveLength(20);
      expect((await get("?q=x&limit=abc")).status).toBe(422);
    });
  });
});

const BENCH_ROWS = Number(process.env.COMPANYDIR_BENCH_ROWS ?? 0);
const SAMPLE_FILE = process.env.COMPANYDIR_SAMPLE_FILE;
const describeBench = BENCH_ROWS > 0 || SAMPLE_FILE ? describeWithDb : describe.skip;

describeBench("company directory search latency", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let actor: UserActor;

  /** Inserts synthetic companies straight into the table (test setup, not the import). */
  async function loadSynthetic(count: number): Promise<void> {
    const snapshotId = newId();
    await db.execute(sql`
      INSERT INTO companydir.snapshot (id, snapshot_date, file_sha256, outcome)
      VALUES (${snapshotId}, '2026-12-07', ${"0".repeat(64)}, 'applied')`);
    const rand = seededRandom(20261213);
    const batch = 5_000;
    for (let start = 0; start < count; start += batch) {
      const rows: { name: string; norm: string; idno: string; status: string }[] = [];
      for (let n = start; n < Math.min(count, start + batch); n += 1) {
        const name = syntheticRegisterName(rand);
        rows.push({
          name,
          norm: normalizeCompanyName(name),
          idno: `1${String(n).padStart(12, "0")}`,
          // About 44 % of the real register is liquidated.
          status: rand() < 0.44 ? "liquidated" : rand() < 0.05 ? "insolvent" : "active",
        });
      }
      await db.execute(sql`
        INSERT INTO companydir.company
          (id, source_key, idno, name, name_norm, status, row_hash, first_seen_snapshot, last_seen_snapshot)
        SELECT gen_random_uuid(), t.idno, t.idno, t.name, t.norm, t.status::companydir.company_status,
               md5(t.idno) || md5(t.name), ${snapshotId}, ${snapshotId}
          FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
            AS t(name text, norm text, idno text, status text)`);
    }
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 2 });
    db = drizzle(pool);
    const userId = await createUser(db, { role: "admin" });
    actor = reader(userId, new Set(["companydir.read", "companydir.sync"]));
    if (SAMPLE_FILE) {
      const report = await importRegisterFile(db, actor, {
        path: SAMPLE_FILE,
        sha256: sha256File(readFileSync(SAMPLE_FILE)),
        source: null,
      });
      expect(report.outcome).toBe("applied");
    } else {
      await loadSynthetic(BENCH_ROWS);
    }
    await db.execute(sql`VACUUM ANALYZE companydir.company`);
  }, 900_000);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("answers within 50 ms at the 95th percentile", { timeout: 600_000 }, async () => {
    const { rows: sample } = await db.execute<{ name: string; name_norm: string; idno: string }>(
      sql`SELECT name, name_norm, idno FROM companydir.company TABLESAMPLE SYSTEM (1) REPEATABLE (7)
           WHERE idno IS NOT NULL LIMIT 60`,
    );
    const rand = seededRandom(5);
    const queries: { kind: string; q: string; expect?: string }[] = [];
    const add = (kind: string, list: readonly string[], expected?: readonly string[]) =>
      list.forEach((q, i) => queries.push({ kind, q, expect: expected?.[i] }));
    add("2 chars", ["ag", "co", "mo", "se", "tr", "al", "lu", "ma", "pr", "sc", "ăș", "ив"]);
    add("common word", [
      "grup",
      "com",
      "service",
      "construct",
      "trans",
      "agro",
      "auto",
      "lux",
      "srl",
      "societatea cu raspundere limitata",
      "lift",
      "euro",
    ]);
    add("3 to 5 chars", ["gru", "tran", "popes", "rusu", "ion", "mold", "nova", "cebs", "ala"]);
    add("person", ["popescu ion", "rusu maria", "ciobanu", "zavtur alexei", "Гуцу Ион"]);
    add(
      "full name",
      sample.slice(0, 25).map((r) => r.name),
      sample.slice(0, 25).map((r) => r.name_norm),
    );
    add(
      "typo",
      sample.slice(25, 45).map((r) => {
        const s = r.name_norm;
        const at = Math.floor(rand() * s.length);
        return s.slice(0, at) + s.slice(at + 1);
      }),
      sample.slice(25, 45).map((r) => r.name_norm),
    );
    add("cyrillic", ["августелифт", "ооо альфа", "строй", "сервис", "лифт", "молдова"]);
    add(
      "idno",
      sample.slice(45, 60).flatMap((r) => [r.idno, r.idno.slice(0, 4), r.idno.slice(0, 7)]),
    );

    // Warm up the caches, as a running app would be, and count how often the
    // company a full name or a typo came from is in the first 10 hits.
    const found = new Map<string, { hit: number; of: number }>();
    for (const { kind, q, expect: norm } of queries) {
      const hits = await searchCompanies(db, actor, { q, limit: 10 });
      if (!norm) continue;
      const entry = found.get(kind) ?? { hit: 0, of: 0 };
      entry.of += 1;
      if (hits.some((h) => normalizeCompanyName(h.name) === norm)) entry.hit += 1;
      found.set(kind, entry);
    }
    const times: { kind: string; ms: number }[] = [];
    for (let round = 0; round < 3; round += 1) {
      for (const { kind, q } of queries) {
        const started = performance.now();
        await searchCompanies(db, actor, { q, limit: 10 });
        times.push({ kind, ms: performance.now() - started });
      }
    }
    const pct = (values: number[], p: number) => {
      const sorted = [...values].sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
    };
    const summary = (list: number[]) =>
      `n=${list.length} p50=${pct(list, 50).toFixed(1)}ms p95=${pct(list, 95).toFixed(1)}ms max=${Math.max(...list).toFixed(1)}ms`;
    const { rows: count } = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM companydir.company`,
    );
    const lines = [
      `companydir search over ${count[0]!.n} rows: ${summary(times.map((t) => t.ms))}`,
    ];
    lines.push(`  names only: ${summary(times.filter((t) => t.kind !== "idno").map((t) => t.ms))}`);
    for (const kind of new Set(times.map((t) => t.kind))) {
      const recall = found.get(kind);
      lines.push(
        `  ${kind}: ${summary(times.filter((t) => t.kind === kind).map((t) => t.ms))}` +
          (recall ? ` found in top 10: ${recall.hit}/${recall.of}` : ""),
      );
    }
    console.info(lines.join("\n"));
    expect(
      pct(
        times.map((t) => t.ms),
        95,
      ),
    ).toBeLessThan(50);
  });
});
