# Queria EDINET API

EDINET コード・証券コード・法人番号で会社を引き、有価証券報告書・半期報告書から作った財務・指標・セグメント・大株主・政策保有株式・主要な設備・主要な顧客の表を、会社ごとに返す API です。データは Queria の公開データセット `queria/edinet` から読みます。

## 使い方

```bash
# 会社 (EDINET コード・証券コード・法人番号のどれでもよい)
curl -H "Authorization: Bearer $QUERIA_API_KEY" "https://edinet.queria.io/v1/companies/7203"
# 年度ごとの財務
curl -H "Authorization: Bearer $QUERIA_API_KEY" "https://edinet.queria.io/v1/companies/7203/financials"
# 2024 年度のセグメント
curl -H "Authorization: Bearer $QUERIA_API_KEY" "https://edinet.queria.io/v1/companies/E02144/segments?fiscal_year=2024"
# 業種別の指標の分布
curl -H "Authorization: Bearer $QUERIA_API_KEY" "https://edinet.queria.io/v1/industry-benchmarks?industry=輸送用機器&metric=roe"
```

会社ごとのパスは `financials`・`semiannual-financials`・`metrics`・`segments`・`sga-expenses`・`major-shareholders`・`cross-shareholdings`・`facilities`・`main-customers`・`financial-checks` です。応答の `rows` は決算期の古い順で、列は `queria/edinet` の同じ名前の表と同じです。列の意味は queria.io の表の説明にあります。

API キーは `Authorization: Bearer` で渡します。`key` のクエリで渡せるのは、Origin を登録したブラウザ用のキーだけです。キーは [queria.io](https://queria.io/settings/developer-keys) でログインして発行します。呼び出しの回数の上限は、無料のキーが 1 分に 300 回・1 日 5 万回、Pro のキーが 1 分に 3,000 回です。無料のキーで結果を公開するときは、応答の `source.attribution` も表示してください。

データの読み方と応答の形は [DESIGN.md](DESIGN.md) にあります。仕様書は https://edinet.queria.io/docs にあります。

## セルフホスト

```bash
pnpm install
pnpm exec cf auth login
pnpm self-host
```

`https://edinet.<アカウントのサブドメイン>.workers.dev` で API が動きます。データは `https://data.queria.io/datasets/queria/edinet/` から HTTP の Range で読みます。上限は IP アドレスごとに 1 分 300 回のデータファイルの読みです。足りないときは、Queria の API トークン（`qk_`）を secret の `QUERIA_TOKEN` に入れます。API キーの照合と回数の上限は付けていません。

## 開発

```bash
pnpm install
pnpm test        # vitest (Node)
pnpm typecheck
pnpm check       # oxlint + oxfmt --check
```

テストのデータは `test/make-fixture.py` が作ります（`uv run --with duckdb python test/make-fixture.py`）。

## デプロイ

`pnpm run deploy`（本番、`queria-edinet`、https://edinet.queria.io）か `pnpm run deploy:stg`（stg、`queria-edinet-stg`、https://edinet.stg.queria.io）で出します。

## ライセンス

[Functional Source License 1.1, MIT Future License](LICENSE.md)
