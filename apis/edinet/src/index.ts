// EDINET の API (edinet.queria.io)。EDINET コード・証券コード・法人番号で会社を引き、有価証券報告書から作った
// 会社ごとの表 (財務・指標・セグメント・大株主など) の行を返す。データは queria/edinet データセット。
// エラーの形・CORS・API キーの照合 (/v1/*) は共通 (@queria-io/api-kit)
import {
  type ApiBindings,
  ApiError,
  apiApp,
  cachedStore,
  datasetStore,
  dataOriginOf,
  type DataEnv,
  errorResponse,
  fail,
  followMain,
  versionName,
  waitUntilOf,
} from "@queria-io/api-kit";
import { cacheApiFooterCache, tableFiles } from "@queria-io/fdl";
import type { Context } from "hono";

import { sourceOf } from "./attribution";
import { type Data, findCompany, openData, parseId } from "./data";
import { DOCS_HTML, openapi } from "./openapi";
import { COMPANY_COLUMNS, COMPANY_TABLES, type CompanyPath } from "./resources";
import { plain, plainRow } from "./values";

export type Env = DataEnv &
  ApiBindings & {
    /** 読むデータセット (所有者/名前)。queria/edinet */
    DATASET: string;
  };

type Row = Record<string, unknown>;

/** データセットの読み口。isolate の中で 1 つ作り、refs/heads/main は waitUntil で裏で読み直す */
let main: ((waitUntil?: (p: Promise<unknown>) => void) => Promise<{ value: Data }>) | undefined;

const loadData = async (c: Context<{ Bindings: Env }>): Promise<Data> => {
  if (!main) {
    const name = c.env.DATASET;
    const raw = datasetStore(name, dataOriginOf(c.env));
    // Cache API は Workers にしかない (テストの Node には無い)
    const cache = typeof caches === "undefined" ? undefined : caches.default;
    const store = cache ? cachedStore(raw, cache, `https://edinet.invalid/${name}/`) : raw;
    const footers = cache ? cacheApiFooterCache(cache) : undefined;
    main = followMain(store, (v) =>
      openData(
        store,
        versionName(name.split("/").pop() ?? name, v),
        (t) => tableFiles(v, t),
        footers,
      ),
    );
  }
  return (await main(waitUntilOf(c))).value;
};

/** 応答の company。会社の一覧の行から、どの表にも共通する 4 つだけを返す */
const companyOf = (r: Row) => ({
  edinet_code: String(r.edinet_code),
  securities_code: (r.securities_code as string | null) ?? null,
  legal_entity_number: (r.legal_entity_number as string | null) ?? null,
  name: String(r.filer_name),
});

const ID_MESSAGE =
  "id must be an EDINET code (E and 5 digits), a securities code (4 or 5 characters) or a 13-digit corporate number";

/** 決算期の古い順。period_end は Parquet の DATE (Date) なので、YYYY-MM-DD にしてから比べる */
const byPeriod = (a: Row, b: Row) =>
  String(plain(a.period_end) ?? "").localeCompare(String(plain(b.period_end) ?? ""));

/**
 * アプリを作る。load はリクエストからデータの読み口を返す (本番は data.queria.io、テストは手元の Parquet)
 */
export const createApp = (load: (c: Context<{ Bindings: Env }>) => Promise<Data> = loadData) => {
  const app = apiApp<{ Bindings: Env }>("edinet");

  const company = async (c: Context<{ Bindings: Env }>, data: Data) => {
    const id = parseId(c.req.param("id") ?? "");
    if (!id) return { error: fail("invalid_request", ID_MESSAGE) };
    const row = findCompany(await data.companies(), id);
    if (!row) return { error: fail("not_found", `No company has the ${id.kind} ${id.value}`) };
    return { row };
  };

  app.get("/v1/companies/:id", async (c) => {
    const data = await load(c);
    const found = await company(c, data);
    if ("error" in found) return found.error;
    return c.json({ company: plainRow(found.row), source: sourceOf(data) });
  });

  app.get("/v1/companies/:id/:resource", async (c) => {
    const resource = c.req.param("resource");
    if (!Object.hasOwn(COMPANY_TABLES, resource)) return fail("not_found", "No such endpoint");
    const fiscalYear = c.req.query("fiscal_year") || null;
    if (fiscalYear !== null && !/^\d{4}$/.test(fiscalYear)) {
      return fail("invalid_request", "fiscal_year must be a year of 4 digits");
    }
    const data = await load(c);
    const found = await company(c, data);
    if ("error" in found) return found.error;
    const code = String(found.row.edinet_code);
    const rows = (await data.rowsOf(COMPANY_TABLES[resource as CompanyPath].table, code))
      .filter((r) => fiscalYear === null || String(r.fiscal_year) === fiscalYear)
      .sort(byPeriod);
    return c.json({
      company: companyOf(found.row),
      rows: rows.map((r) => plainRow(r, COMPANY_COLUMNS)),
      source: sourceOf(data),
    });
  });

  app.get("/v1/industry-benchmarks", async (c) => {
    const industry = c.req.query("industry") || null;
    if (industry === null) return fail("invalid_request", "industry is required");
    const fiscalYear = c.req.query("fiscal_year") || null;
    if (fiscalYear !== null && !/^\d{4}$/.test(fiscalYear)) {
      return fail("invalid_request", "fiscal_year must be a year of 4 digits");
    }
    const metric = c.req.query("metric") || null;
    const data = await load(c);
    const rows = (await data.benchmarks())
      .filter(
        (r) =>
          r.industry === industry &&
          (fiscalYear === null || String(r.fiscal_year) === fiscalYear) &&
          (metric === null || r.metric === metric),
      )
      .sort(
        (a, b) =>
          Number(a.fiscal_year) - Number(b.fiscal_year) ||
          String(a.metric).localeCompare(String(b.metric)),
      );
    return c.json({ rows: rows.map((r) => plainRow(r)), source: sourceOf(data) });
  });

  const notGet = () =>
    errorResponse(new ApiError("method_not_allowed", "Use GET", 405, { Allow: "GET" }));
  app.all("/v1/companies/:id", notGet);
  app.all("/v1/companies/:id/:resource", notGet);
  app.all("/v1/industry-benchmarks", notGet);

  const DOCS_CACHE = { "Cache-Control": "public, max-age=3600" };
  app.get("/openapi.json", (c) => c.json(openapi, 200, DOCS_CACHE));
  app.get("/docs", (c) => c.html(DOCS_HTML, 200, DOCS_CACHE));
  app.get("/", (c) => c.redirect("/docs", 302));
  return app;
};

export default createApp();
