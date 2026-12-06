# 経済波及効果 API

産業連関表の逆行列係数から、最終需要の増加（イベントの開催・施設の建設・観光客の消費など）が生む生産・粗付加価値・雇用者所得の増加（経済波及効果）を計算する Cloudflare Workers の API です。表はこのリポジトリのデータセット（Queria の `io_tables`）の全国の産業連関表・接続産業連関表・延長産業連関表です。

- `GET /v1/tables`: 計算に使える表の一覧（`kind`・`year` で絞る）
- `GET /v1/tables/{table_id}`: 表の部門と係数
- `POST /v1/impact`: 最終需要の増加から経済波及効果を計算する

仕様は `/docs`（`/openapi.json`）にあります。

```bash
curl -X POST "https://economic-impact.queria.io/v1/impact?key=$KEY" \
  -H 'Content-Type: application/json' \
  -d '{"table_id":"national_2020_37","demand":[{"sector":"11","amount":10000}],"consumption_rate":0.7}'
```

## 計算方法

`src/impact.ts` が計算します。データを読む処理を持たないので、ブラウザでもサーバーでも同じように使えます。

1. 直接効果: 最終需要の増加 d のうち国内で生産される分 (I - M) d。M は輸入係数の対角行列です。`domestic: true` のときは d をそのまま使います（地元の工事の発注額など、国内で生産されることが分かっている需要）
2. 1 次波及効果: 直接効果を満たすために生まれる生産 X1 = [I - (I - M)A]^-1 (I - M) d から直接効果を引いた分
3. 2 次波及効果: X1 で増えた雇用者所得に消費転換係数 k を掛けた額を、民間消費支出の構成比で部門に配った需要から生まれる生産。`consumption_rate`（k）を渡したときだけ計算します
4. 粗付加価値と雇用者所得は、それぞれの生産に部門の粗付加価値率と雇用者所得率を掛けて求めます

逆行列係数と部門ごとの係数は、データセットの `japan.leontief_inverse` と `japan.sector_multipliers` をバッチで計算したものです。API は表 ID で 1 つの表の行だけを読み、掛け算と足し算だけをします。

- 需要は生産者価格で渡します。購入者価格の金額は、商業マージンと運輸マージンを商業・運輸の部門に分けてから渡してください
- 全国の表なので、都道府県・市区町村の中だけの効果ではなく、国内全体の効果になります
- 雇用者数の増加は返しません

## セルフホスト

自分の Cloudflare アカウントの Worker として、同じ API を動かせます。Node.js と pnpm を使います。

```bash
cd worker
pnpm install
npx wrangler login
pnpm self-host
```

`https://economic-impact.<アカウントのサブドメイン>.workers.dev` で API が動きます。設定は [`wrangler.self-host.jsonc`](wrangler.self-host.jsonc) にあります。

- 産業連関表は Queria が公開しているデータセット（`https://data.queria.io/datasets/queria/io_tables/`）から HTTP の Range で読みます。データのコピーもバケットも要りません。Queria の更新にそのまま追従します
- data.queria.io の上限は IP アドレスごとに 1 分 300 回のデータファイルの読みです。足りないときは、Queria の API トークン（`qk_`）を secret の `QUERIA_TOKEN` に入れます（`npx wrangler secret put QUERIA_TOKEN -c wrangler.self-host.jsonc`）。上限がトークンごとに 1 分 3,000 回になります
- API キーの照合と回数の上限は付けていません。外に公開するときは、Cloudflare の WAF のレート制限などで上限をかけます

## 開発

```bash
pnpm install
pnpm test        # vitest
pnpm typecheck
pnpm check       # oxlint + oxfmt --check
pnpm dev         # data.queria.io の公開のデータを読む
```

データは data.queria.io の `datasets/queria/io_tables/` から、FDL の `refs/heads/main` が指すバージョンの Parquet を HTTP の Range で読みます（`src/source.ts`）。

## ライセンス

MIT License（`LICENSE`）。データは出典の利用条件に従います（リポジトリの README.md）。
