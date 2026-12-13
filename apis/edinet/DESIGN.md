# 設計

## 何を返すか

EDINET に提出された有価証券報告書・半期報告書から Queria が作った表 (`queria/edinet` の `filings` スキーマ) のうち、会社ごとの表の行を、1 社分だけ返す。

| パス | 表 |
|---|---|
| `/v1/companies/{id}` | `companies` (EDINET コードリスト) |
| `/v1/companies/{id}/financials` | `company_financials` |
| `/v1/companies/{id}/semiannual-financials` | `company_financials_semiannual` |
| `/v1/companies/{id}/metrics` | `company_metrics` |
| `/v1/companies/{id}/segments` | `company_segments` |
| `/v1/companies/{id}/sga-expenses` | `company_sga_expenses` |
| `/v1/companies/{id}/major-shareholders` | `company_major_shareholders` |
| `/v1/companies/{id}/cross-shareholdings` | `company_cross_shareholdings` |
| `/v1/companies/{id}/facilities` | `company_facilities` |
| `/v1/companies/{id}/main-customers` | `company_main_customers` |
| `/v1/companies/{id}/financial-checks` | `company_financial_checks` |
| `/v1/industry-benchmarks` | `industry_benchmarks` |

- 行の列は表の列と同じ。会社の列 (edinet_code・securities_code・legal_entity_number・filer_name) は行から外し、応答の `company` に 1 回だけ書く。列を足すときはデータセットに足せば、API はそのまま返す
- API は行を選んで並べるだけで、値を計算しない。指標・検算・業種の分布はデータセットの表にある
- 行は決算期 (period_end) の古い順。`fiscal_year` で 1 年度に絞れる
- 有報の本文 (`company_text_blocks`) は、データセットで view にしていて Parquet が無いので、今は返さない

## 会社の引き方

`{id}` は EDINET コード (`E` と 5 桁)、証券コード (4 桁か、末尾に 0 を付けた 5 桁。英字を含むコードもある)、法人番号 (13 桁) のどれでもよい。`companies` を isolate の中でバージョンごとに 1 回読み、そこから引く (1 万 1 千行)。

証券コードと法人番号は 1 社に決まらないことがある (同じ法人が 2 つの EDINET コードを持つ、など)。そのときは上場中の会社を、それでも決まらなければ EDINET コードの若い方を返す。

## データの読み方

`data.queria.io/datasets/queria/edinet/` の `refs/heads/main` が指すバージョンの Parquet を、HTTP の Range で読む。DuckDB も DuckLake のカタログも使わない。Sync で main が進めば、デプロイなしで次の問い合わせから新しいバージョンを読む (`@queria-io/api-kit` の `followMain`)。

dataset-edinet は会社ごとの表を edinet_code の順に並べ、行グループを 2,048 行にして書く。1 社の問い合わせは、ファイルのフッター (Cache API に覚える) と、行グループの最小・最大で絞った行グループ 1 つだけを読む。表を会社ごとのファイルに分けていないのは、どの表も数万〜数十万行で、1 ファイルのフッターが小さいため。行が増えてフッターが大きくなったら、法人プロファイル (dataset-company-profile) と同じく edinet_code の下の桁でファイルを分ける。

## 応答

```json
{
  "company": { "edinet_code": "E00001", "securities_code": "10010", "legal_entity_number": "…", "name": "…" },
  "rows": [ { "fiscal_year": 2024, "period_end": "2025-03-31", "revenue": 1000000000, "…": "…" } ],
  "source": { "dataset": "queria/edinet", "version": "edinet-20261213-…", "attribution": "出典：金融庁 EDINET…" }
}
```

- 金額は円の整数。BIGINT は JSON の数にする (円の金額は Number.MAX_SAFE_INTEGER を超えない)
- 日付は `YYYY-MM-DD`
- エラーは Queria の API で共通の `{"error": {"code", "message"}}`
