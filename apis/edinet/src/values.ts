// Parquet の値を JSON の値にする。BIGINT (bigint) は数に、DATE は YYYY-MM-DD に、TIMESTAMP は ISO 8601 にする。
// 金額は円で、Number.MAX_SAFE_INTEGER (約 9 千兆) を超えない

const DAY = 86_400_000;

export const plain = (v: unknown): unknown => {
  if (typeof v === "bigint") return Number(v);
  if (v instanceof Date) {
    return ((v.getTime() % DAY) + DAY) % DAY === 0 ? v.toISOString().slice(0, 10) : v.toISOString();
  }
  return v ?? null;
};

/** 行の列を、外す列を除いて JSON の値にする */
export const plainRow = (
  row: Record<string, unknown>,
  omit: readonly string[] = [],
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(row)
      .filter(([k]) => !omit.includes(k))
      .map(([k, v]) => [k, plain(v)]),
  );
