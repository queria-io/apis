// 仕様書 (/openapi.json) と、それを人が読める形で出すページ (/docs)。応答の形を変えたら、ここも同じ PR で直す
// (test/index.test.ts が、経路と仕様書のパスがそろっていることを確認する)
import { COMPANY_PATHS, COMPANY_TABLES } from "./resources";

/** API のバージョン。1.0.0 より前は互換性を約束しない */
export const API_VERSION = "0.1.0";

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: object, description: string) => ({
  description,
  content: { "application/json": { schema } },
});
const error = (description: string) => json(ref("Error"), description);
const object = (properties: Record<string, object>, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
});
const nullable = (type: string, description?: string) => ({
  type: [type, "null"],
  ...(description ? { description } : {}),
});

const ID = {
  name: "id",
  in: "path",
  required: true,
  description:
    "会社。EDINET コード (E と 5 桁、E02144 など)、証券コード (4 桁の 7203 か、末尾に 0 を付けた 5 桁の 72030)、法人番号 (13 桁) のどれか。証券コードと法人番号が複数の会社に当たるときは、上場中の会社を返す",
  schema: { type: "string" },
};

const FISCAL_YEAR = {
  name: "fiscal_year",
  in: "query",
  required: false,
  description: "会計年度 (決算期の年度、4 桁)。省くとすべての決算期",
  schema: { type: "string", pattern: "^\\d{4}$" },
};

const COMPANY = object({
  edinet_code: { type: "string", description: "EDINET コード" },
  securities_code: nullable("string", "証券コード (5 桁)。上場していない会社は null"),
  legal_entity_number: nullable("string", "法人番号 (13 桁)"),
  name: { type: "string", description: "提出者名 (EDINET コードリストの今の名前)" },
});

const SOURCE = object({
  dataset: { type: "string", description: "読んだデータセット (所有者/名前)" },
  version: { type: "string", description: "読んだデータセットのバージョン" },
  attribution: { type: "string", description: "出典の表示。結果を公開するときは一緒に表示する" },
});

const ROWS = {
  type: "array",
  items: { type: "object", additionalProperties: true },
};

const ERRORS = {
  "400": error("引数が正しくない (invalid_request)"),
  "401": error("API キーが無いか正しくない"),
  "404": error("会社が無い (not_found)"),
  "429": error("呼び出しの回数の上限 (rate_limited)"),
  "500": error("データを読めない (internal)"),
};

const companyPaths = Object.fromEntries(
  COMPANY_PATHS.map((path) => {
    const t = COMPANY_TABLES[path];
    return [
      `/v1/companies/{id}/${path}`,
      {
        get: {
          summary: t.title,
          description: `${t.description}。行は決算期の古い順。列は queria/edinet の ${t.table.split(".")[1]} の表と同じ (会社の列は company にまとめる)。列の意味は https://queria.io の表の説明にある`,
          parameters: [ID, FISCAL_YEAR],
          responses: {
            "200": json(object({ company: COMPANY, rows: ROWS, source: SOURCE }), `${t.title}の行`),
            ...ERRORS,
          },
        },
      },
    ];
  }),
);

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Queria EDINET API",
    version: API_VERSION,
    description:
      "金融庁 EDINET に提出された有価証券報告書・半期報告書から作った、上場会社などの財務・指標・セグメント・大株主・政策保有株式・主要な設備・主要な顧客の表を、会社ごとに返します。会社は EDINET コード・証券コード・法人番号で引きます。データは Queria の公開データセット queria/edinet で、API は表の行を選んで返すだけです。API キーを Authorization: Bearer で渡してください (key のクエリは Origin を登録したブラウザ用のキーだけ)。キーは queria.io の設定 (https://queria.io/settings/developer-keys) でログインして発行します。無料のキーで結果を公開するときは source.attribution を一緒に表示してください。",
  },
  servers: [{ url: "https://edinet.queria.io" }],
  paths: {
    "/v1/companies/{id}": {
      get: {
        summary: "会社",
        description:
          "EDINET コードリストの会社の情報 (提出者名・業種・上場区分・資本金・決算日・所在地など)。列は queria/edinet の companies の表と同じ",
        parameters: [ID],
        responses: {
          "200": json(
            object({ company: { type: "object", additionalProperties: true }, source: SOURCE }),
            "会社",
          ),
          ...ERRORS,
        },
      },
    },
    ...companyPaths,
    "/v1/industry-benchmarks": {
      get: {
        summary: "業種別の指標の分布",
        description:
          "財務の指標 (/metrics の列) の、業種・会計年度ごとの第 1 四分位数・中央値・第 3 四分位数。その決算期に上場していた会社だけで集計する",
        parameters: [
          {
            name: "industry",
            in: "query",
            required: true,
            description: "業種 (EDINET コードリストの業種の名前、情報・通信業 など)",
            schema: { type: "string" },
          },
          FISCAL_YEAR,
          {
            name: "metric",
            in: "query",
            required: false,
            description:
              "指標の名前 (roe・operating_margin など、/metrics の列の名前)。省くとすべての指標",
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": json(object({ rows: ROWS, source: SOURCE }), "分布の行。会計年度・指標の順"),
          ...ERRORS,
        },
      },
    },
  },
  components: {
    schemas: {
      Error: object({
        error: object({
          code: { type: "string" },
          message: { type: "string" },
        }),
      }),
    },
    securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
  },
  security: [{ bearer: [] }],
};

export const DOCS_HTML = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Queria EDINET API</title>
</head>
<body>
<script id="api-reference" data-url="/openapi.json"></script>
<script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.74.0"></script>
</body>
</html>`;
