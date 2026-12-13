import { describe, expect, it } from "vitest";

import { impact, ImpactError } from "../src/impact";
import { A, model } from "./model";

/** 生産 x が「中間投入のうち国内の分 + 国内の最終需要」と釣り合うか: x = (I - M) A x + f */
const balances = (x: number[], f: number[]) =>
  x.map((xi, i) => {
    const m = model.sectors[i]!.import_coefficient;
    return xi - ((1 - m) * A[i]!.reduce((s, a, j) => s + a * x[j]!, 0) + f[i]!);
  });

describe("impact", () => {
  it("直接効果は輸入の分を除き、直接と 1 次波及を足した生産が需要と釣り合う", () => {
    const r = impact(model, [{ code: "01", amount: 100 }]);
    expect(r.sectors.map((s) => s.direct)).toEqual([80, 0]);
    const x1 = r.sectors.map((s) => s.direct + s.first_indirect);
    expect(x1[0]).toBeCloseTo(72 / 0.78, 10);
    expect(x1[1]).toBeCloseTo(24 / 0.78, 10);
    for (const gap of balances(x1, [80, 0])) expect(gap).toBeCloseTo(0, 10);
    expect(r.direct).toEqual({ output: 80, value_added: 40, compensation: 24 });
    expect(r.second_indirect).toBeNull();
    expect(r.total.output).toBeCloseTo(96 / 0.78, 10);
    expect(r.multiplier).toBeCloseTo(96 / 0.78 / 100, 10);
  });

  it("domestic のときは輸入係数を掛けない", () => {
    const r = impact(model, [{ code: "01", amount: 100 }], { domestic: true });
    expect(r.direct.output).toBe(100);
  });

  it("2 次波及は雇用者所得 × 消費転換係数を消費の構成比で配った需要から計算する", () => {
    const r = impact(model, [{ code: "01", amount: 100 }], { consumptionRate: 0.7 });
    const x1 = r.sectors.map((s) => s.direct + s.first_indirect);
    const consumption = 0.7 * (0.3 * x1[0]! + 0.4 * x1[1]!);
    const f2 = [0.8 * 0.25 * consumption, 0.75 * consumption];
    const x2 = r.sectors.map((s) => s.second_indirect!);
    for (const gap of balances(x2, f2)) expect(gap).toBeCloseTo(0, 10);
    expect(r.total.output).toBeCloseTo(x1[0]! + x1[1]! + x2[0]! + x2[1]!, 10);
    expect(r.second_indirect!.value_added).toBeCloseTo(0.5 * x2[0]! + 0.6 * x2[1]!, 10);
  });

  it("知らない部門と重複は断る", () => {
    expect(() => impact(model, [{ code: "99", amount: 1 }])).toThrow(ImpactError);
    expect(() =>
      impact(model, [
        { code: "01", amount: 1 },
        { code: "01", amount: 2 },
      ]),
    ).toThrow(ImpactError);
  });

  it("2 次波及の係数が無い表で consumption_rate を渡すと断る", () => {
    const old = {
      ...model,
      sectors: model.sectors.map((s) => ({ ...s, compensation_ratio: null })),
    };
    expect(() => impact(old, [{ code: "01", amount: 1 }], { consumptionRate: 0.7 })).toThrow(
      ImpactError,
    );
    expect(impact(old, [{ code: "01", amount: 1 }]).direct.compensation).toBeNull();
  });
});
