# Queria APIs

Queria の API と、API の Worker が共有する部品をまとめたリポジトリです。

| ディレクトリ | 内容 |
|---|---|
| [apis/economic-impact](apis/economic-impact) | 産業連関表から最終需要の増加が生む経済波及効果を計算する API |
| [packages/api-kit](packages/api-kit) | API の Worker が共有する部品（キーの確認、エラーの形、CORS、カーソル、data.queria.io からのデータセットの読み込み） |

各 API の動かし方・テスト・デプロイは、それぞれのディレクトリの README にあります。

ほかの API は、それぞれのリポジトリで管理しています。

| リポジトリ | 内容 |
|---|---|
| [queria-io/geocoder](https://github.com/queria-io/geocoder) | 住所と座標を相互に引く API |
| [queria-io/company-resolver](https://github.com/queria-io/company-resolver) | 企業名・住所・電話番号から法人番号を照合する API |
| [queria-io/places](https://github.com/queria-io/places) | 日本の地名・駅・施設を入力の途中と座標から引く API |
| [queria-io/routes](https://github.com/queria-io/routes) | 道路網のタイルと、到達圏を計算するライブラリと API |
| [queria-io/maps](https://github.com/queria-io/maps) | 地図のスタイル・タイルと @queria-io/maps |
| [queria-io/analytics](https://github.com/queria-io/analytics) | 範囲・候補地・業種ごとに人口と施設を集計する API |
| [queria-io/deflator](https://github.com/queria-io/deflator) | 物価指数で年や月をまたいだ金額を換算する API |
| [queria-io/profile](https://github.com/queria-io/profile) | 地域・法人・地点のよく使う指標を返す API |
| [queria-io/subsidy-search](https://github.com/queria-io/subsidy-search) | 法人の条件から対象になりうる補助金を返す API |

## 開発

JavaScript のパッケージは 1 つの pnpm ワークスペースです。

```sh
pnpm install
pnpm test
pnpm typecheck
```

## ライセンス

[Functional Source License 1.1, MIT Future License](LICENSE.md) です。ディレクトリに別のライセンスファイルがある場合は、そのディレクトリにはそちらが適用されます。
