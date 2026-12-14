# Queria APIs

Queria の API と、API の Worker が共有する部品をまとめたリポジトリです。

| ディレクトリ | 内容 |
|---|---|
| [apis/geocoder](apis/geocoder) | 住所と座標を相互に引くジオコーダー API |
| [apis/places](apis/places) | 日本の地名・駅・施設を入力の途中と座標から引く API |
| [apis/routes](apis/routes) | 道路網のタイルと、到達圏を計算するライブラリと API |
| [apis/maps](apis/maps) | 地図のスタイル・タイルと @queria-io/maps |
| [apis/analytics](apis/analytics) | 範囲・候補地・業種ごとに人口と施設を集計する API |
| [apis/deflator](apis/deflator) | 物価指数で年や月をまたいだ金額を換算する API |
| [apis/company-resolver](apis/company-resolver) | 企業名・住所・電話番号から法人番号を照合する API |
| [apis/profile](apis/profile) | 地域・法人・地点のよく使う指標を返す API |
| [apis/subsidies](apis/subsidies) | 法人の条件から対象になりうる補助金を返す API |
| [apis/economic-impact](apis/economic-impact) | 産業連関表から最終需要の増加が生む経済波及効果を計算する API |
| [packages/api-kit](packages/api-kit) | API の Worker が共有する部品（キーの確認、エラーの形、CORS、カーソル、data.queria.io からのデータセットの読み込み） |

各 API の動かし方・テスト・デプロイは、それぞれのディレクトリの README にあります。

## 開発

JavaScript のパッケージは 1 つの pnpm ワークスペースです。

```sh
pnpm install
pnpm test
pnpm typecheck
```

## 運用指標

公開 API の本番・ステージング Worker では、Workers Logs、Traces、Issues の保存を無効にします。API キーの照合と利用量の集計は既存の仕組みを使います。

- HTTP ステータス別の件数は、ゾーンの `httpRequestsAdaptiveGroups` で対象ホストと `requestSource: "eyeball"` を指定し、`edgeResponseStatus` ごとの `count` を取得します。
- 処理時間の中央値と 99 パーセンタイルは、アカウントの `workersInvocationsAdaptive` で対象の `scriptName` を指定し、`wallTimeP50` と `wallTimeP99` を取得します。処理時間には Worker が待機した I/O や `waitUntil()` が含まれます。

確認方法は [Cloudflare Workers のメトリクス](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/) を参照してください。

## ライセンス

[Functional Source License 1.1, MIT Future License](LICENSE.md) です。ディレクトリに別のライセンスファイルがある場合は、そのディレクトリにはそちらが適用されます。
