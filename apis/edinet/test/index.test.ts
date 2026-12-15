import { describe, expect, it } from "vitest";

import { findCompany, parseId } from "../src/data";
import { createApp } from "../src/index";
import { openapi } from "../src/openapi";
import { COMPANY_PATHS } from "../src/resources";
import { fixtureData } from "./fixture";

const data = fixtureData();
const app = createApp(async () => data);
// KEYS が無いと API キーを照合しない (@queria-io/api-kit)
const ENV = { DATASET: "queria/edinet" };
const get = async (path: string) => {
  const res = await app.request(`https://edinet.test${path}`, {}, ENV);
  return { status: res.status, body: (await res.json()) as Record<string, any> };
};

describe("parseId", () => {
  it("EDINET コード・証券コード・法人番号を見分ける", () => {
    expect(parseId("E02144")).toEqual({ kind: "edinet_code", value: "E02144" });
    expect(parseId("7203")).toEqual({ kind: "securities_code", value: "72030" });
    expect(parseId("72030")).toEqual({ kind: "securities_code", value: "72030" });
    expect(parseId("130a")).toEqual({ kind: "securities_code", value: "130A0" });
    expect(parseId("1180301018771")).toEqual({
      kind: "legal_entity_number",
      value: "1180301018771",
    });
    expect(parseId("e02144")).toBeNull();
    expect(parseId("123")).toBeNull();
  });

  it("同じ法人番号の会社が 2 つあれば上場中の会社を返す", () => {
    const rows = [
      { edinet_code: "E00001", listing_status: "非上場", legal_entity_number: "1" },
      { edinet_code: "E00002", listing_status: "上場", legal_entity_number: "1" },
    ];
    expect(findCompany(rows, { kind: "legal_entity_number", value: "1" })?.edinet_code).toBe(
      "E00002",
    );
  });
});

describe("/v1/companies/{id}", () => {
  it("証券コードで会社を引く", async () => {
    const { status, body } = await get("/v1/companies/1005");
    expect(status).toBe(200);
    expect(body.company.edinet_code).toBe("E00005");
    expect(body.company.capital).toBe(5000000);
    expect(body.source).toEqual({
      dataset: "queria/edinet",
      version: "edinet-20261213-fixture",
      attribution: expect.stringContaining("EDINET"),
    });
  });

  it("法人番号が 2 社に当たるときは上場中の会社を返す", async () => {
    const { body } = await get("/v1/companies/1000000000300");
    expect(body.company.edinet_code).toBe("E00300");
  });

  it("無い会社は 404、形の違う id は 400", async () => {
    expect((await get("/v1/companies/E09999")).status).toBe(404);
    expect((await get("/v1/companies/E1")).body.error.code).toBe("invalid_request");
  });
});

describe("/v1/companies/{id}/{resource}", () => {
  it("その会社の行だけを決算期の順に返す", async () => {
    const reads = { reads: 0 };
    const local = createApp(async () => fixtureData(reads));
    const res = await local.request("https://edinet.test/v1/companies/E00150/financials", {}, ENV);
    const body = (await res.json()) as Record<string, any>;
    expect(body.company).toEqual({
      edinet_code: "E00150",
      securities_code: "11500",
      legal_entity_number: "1000000000150",
      name: "テスト150株式会社",
    });
    expect(body.rows.map((r: any) => r.period_end)).toEqual([
      "2023-03-31",
      "2024-03-31",
      "2025-03-31",
    ]);
    expect(body.rows[0]).toEqual({
      fiscal_year: 2022,
      period_end: "2023-03-31",
      revenue: 150000000 * 2022,
      operating_margin: expect.any(Number),
    });
    // 会社の一覧と財務の表のそれぞれで、ファイルの末尾・フッター・行グループを 1 回ずつ読む。
    // 財務は 900 行 (15 行グループ) のうち、行グループの最小・最大で 1 つだけを読む
    expect(reads.reads).toBe(6);
  });

  it("fiscal_year で決算期を絞る", async () => {
    const { body } = await get("/v1/companies/E00150/segments?fiscal_year=2023");
    expect(body.rows.map((r: any) => r.fiscal_year)).toEqual([2023]);
  });

  it("どの表も読める", async () => {
    for (const path of COMPANY_PATHS) {
      const { status, body } = await get(`/v1/companies/E00001/${path}`);
      expect(status, path).toBe(200);
      expect(body.rows.length, path).toBe(3);
    }
  });

  it("知らない表は 404、形の違う fiscal_year は 400", async () => {
    expect((await get("/v1/companies/E00001/unknown")).status).toBe(404);
    expect((await get("/v1/companies/E00001/financials?fiscal_year=23")).status).toBe(400);
  });
});

describe("/v1/industry-benchmarks", () => {
  it("業種・年度・指標で絞る", async () => {
    const { body } = await get(
      `/v1/industry-benchmarks?industry=${encodeURIComponent("小売業")}&fiscal_year=2024&metric=roe`,
    );
    expect(body.rows).toEqual([
      {
        industry: "小売業",
        fiscal_year: 2024,
        metric: "roe",
        companies: 100,
        p25: 0.05,
        median: 0.1,
        p75: 0.2,
      },
    ]);
  });

  it("industry が無ければ 400", async () => {
    expect((await get("/v1/industry-benchmarks")).status).toBe(400);
  });
});

describe("仕様書", () => {
  it("仕様書のパスはどれも 404 にならない", async () => {
    for (const path of Object.keys(openapi.paths)) {
      const url =
        path.replace("{id}", "E00001") + (path.includes("benchmarks") ? "?industry=x" : "");
      expect((await app.request(`https://edinet.test${url}`, {}, ENV)).status, path).not.toBe(404);
    }
  });

  it("/openapi.json と /docs を返す", async () => {
    expect(((await get("/openapi.json")).body as { openapi: string }).openapi).toBe("3.1.0");
    const docs = await app.request("https://edinet.test/docs", {}, ENV);
    expect(docs.headers.get("content-type")).toContain("text/html");
  });

  it("GET 以外は 405", async () => {
    const res = await app.request(
      "https://edinet.test/v1/companies/E00001",
      { method: "POST" },
      ENV,
    );
    expect(res.status).toBe(405);
  });
});
