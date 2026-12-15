// データの読み方。Queria の edinet データセット (FDL のリポジトリ) の refs/heads/main が指すバージョンの Parquet を、
// data.queria.io から HTTP の Range で読む。DuckDB もカタログも使わない。Sync で main が進めば、デプロイなしで読む先が切り替わる。
// 会社ごとの表は edinet_code の順に並び、行グループは 2,048 行 (queria-io/dataset-edinet の dbt_project.yml)。
// 1 社の問い合わせは、行グループの最小・最大で絞って行グループ 1 つだけを読む
import { Unavailable } from "@queria-io/api-kit";
import {
  type DataFile,
  type FooterCache,
  openParquet,
  type ParquetFile,
  readRows,
  readWhere,
  type Store,
} from "@queria-io/fdl";

import { BENCHMARKS_TABLE, COMPANIES_TABLE } from "./resources";

type Row = Record<string, unknown>;

/** 1 つのバージョンの読み口 */
export type Data = {
  /** 応答に載せるバージョン */
  version: string;
  /** 会社の一覧 (filings.companies)。isolate の中でバージョンごとに 1 回だけ読む */
  companies: () => Promise<Row[]>;
  /** 会社ごとの表の、その会社の行 */
  rowsOf: (table: string, edinetCode: string) => Promise<Row[]>;
  /** 業種別の指標の分布 (filings.industry_benchmarks) の全行 */
  benchmarks: () => Promise<Row[]>;
};

/** 開いた結果を覚える。失敗は覚えず、次に呼ばれたときに開き直す */
const once = <K, T>(open: (key: K) => Promise<T>): ((key: K) => Promise<T>) => {
  const kept = new Map<K, Promise<T>>();
  return (key) => {
    const hit = kept.get(key);
    if (hit) return hit;
    const value = open(key);
    kept.set(key, value);
    value.catch(() => {
      if (kept.get(key) === value) kept.delete(key);
    });
    return value;
  };
};

/**
 * バージョンの読み口を作る。files は表 (スキーマ.表) のデータファイル (FDL の tableFiles)。
 * 無い表は Unavailable (データセットの形が変わったもの) にする
 */
export const openData = (
  store: Store,
  version: string,
  files: (table: string) => DataFile[] | undefined,
  cache?: FooterCache,
): Data => {
  const parquets = once(async (table: string): Promise<ParquetFile[]> => {
    const data = files(table);
    if (!data) throw new Unavailable(`No table ${table}`);
    return Promise.all(data.map((f) => openParquet(store, f, { cache })));
  });
  const all = once(async (table: string): Promise<Row[]> =>
    (await Promise.all((await parquets(table)).map((f) => readRows<Row>(f)))).flat(),
  );
  return {
    version,
    companies: () => all(COMPANIES_TABLE),
    benchmarks: () => all(BENCHMARKS_TABLE),
    rowsOf: async (table, edinetCode) =>
      (
        await Promise.all(
          (await parquets(table)).map((f) => readWhere<Row>(f, "edinet_code", edinetCode)),
        )
      ).flat(),
  };
};

/** 会社を引くコードの種類 */
export type IdKind = "edinet_code" | "securities_code" | "legal_entity_number";

/**
 * パスの id の種類と、表での形。EDINET コード (E と 5 桁)、証券コード (4 桁か、末尾の 0 を付けた 5 桁。英字を含むものもある)、
 * 法人番号 (13 桁)。どれでもなければ null
 */
export const parseId = (id: string): { kind: IdKind; value: string } | null => {
  if (/^E\d{5}$/.test(id)) return { kind: "edinet_code", value: id };
  if (/^\d{13}$/.test(id)) return { kind: "legal_entity_number", value: id };
  const code = id.toUpperCase();
  if (/^\d[0-9A-Z]{3}$/.test(code)) return { kind: "securities_code", value: `${code}0` };
  if (/^\d[0-9A-Z]{3}0$/.test(code)) return { kind: "securities_code", value: code };
  return null;
};

/**
 * id の会社。証券コードと法人番号は 1 社に決まらないことがある (上場廃止のあとに同じ証券コードが別の会社に付く、
 * 同じ法人が提出者として 2 つの EDINET コードを持つ)。そのときは上場中の会社を、それでも決まらなければ EDINET コードの若い方を返す
 */
export const findCompany = (rows: Row[], id: { kind: IdKind; value: string }): Row | null => {
  const found = rows.filter((r) => r[id.kind] === id.value);
  const listed = found.filter((r) => r.listing_status === "上場");
  const pick = (listed.length > 0 ? listed : found).sort((a, b) =>
    String(a.edinet_code).localeCompare(String(b.edinet_code)),
  );
  return pick[0] ?? null;
};
