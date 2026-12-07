import { describe, expect, it } from "vitest";

import { buildModel, dataOptionsOf, datasetStore, Unavailable } from "../src/source";
import { model } from "./model";

describe("buildModel", () => {
  it("行の並びによらず部門の順の行列にする", () => {
    const n = 2;
    const rows = [...model.inverse].map((open, k) => ({
      row_code: model.sectors[Math.floor(k / n)]!.code,
      col_code: model.sectors[k % n]!.code,
      open,
    }));
    expect(buildModel(model.sectors, rows.reverse()).inverse).toEqual(model.inverse);
  });

  it("逆行列係数が欠けた表は読めないものとして止める", () => {
    expect(() => buildModel(model.sectors, [])).toThrow(Unavailable);
    expect(() => buildModel([], [])).toThrow(Unavailable);
  });
});

describe("dataOptionsOf", () => {
  it("サービスバインディングで読むときは名乗らず、公開の URL を読むときだけトークンで名乗る", () => {
    const gateway = { fetch: async () => new Response("ok") } as unknown as Fetcher;
    const through = dataOptionsOf({ DATA_GATEWAY: gateway, QUERIA_TOKEN: "qk_x" });
    expect(through.headers).toBeUndefined();
    expect(through.fetch).toBeTypeOf("function");
    expect(dataOptionsOf({ QUERIA_TOKEN: "qk_x" }).headers).toEqual({
      Authorization: "Bearer qk_x",
    });
    expect(dataOptionsOf({}).headers).toEqual({});
  });

  it("自分の R2 バケットがあれば、それだけを読む", () => {
    const bucket = {} as R2Bucket;
    const gateway = { fetch: async () => new Response("ok") } as unknown as Fetcher;
    expect(dataOptionsOf({ DATA: bucket, DATA_GATEWAY: gateway, QUERIA_TOKEN: "qk_x" })).toEqual({
      bucket,
    });
  });
});

describe("datasetStore", () => {
  it("バケットは datasets/<データセット>/ の下を読み、data.queria.io は読まない", async () => {
    const keys: string[] = [];
    const bucket = {
      head: async () => null,
      get: async (key: string) => {
        keys.push(key);
        return { text: async () => "01a22a7f" };
      },
    } as unknown as R2Bucket;
    expect(await datasetStore("queria/io_tables", { bucket }).text("refs/heads/main")).toBe(
      "01a22a7f",
    );
    expect(keys).toEqual(["datasets/queria/io_tables/refs/heads/main"]);
  });
});
