import { describe, expect, it } from "vitest";

import { buildModel, httpOptionsOf, Unavailable } from "../src/source";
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

describe("httpOptionsOf", () => {
  it("サービスバインディングで読むときは名乗らず、公開の URL を読むときだけトークンで名乗る", () => {
    const gateway = { fetch: async () => new Response("ok") } as unknown as Fetcher;
    expect(httpOptionsOf(gateway, "qk_x").headers).toBeUndefined();
    expect(httpOptionsOf(gateway, "qk_x").fetch).toBeTypeOf("function");
    expect(httpOptionsOf(undefined, "qk_x").headers).toEqual({ Authorization: "Bearer qk_x" });
    expect(httpOptionsOf(undefined, undefined).headers).toEqual({});
  });
});
