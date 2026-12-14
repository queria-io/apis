# Queria Maps

maps.queria.io の地図のスタイル・タイルと、それを使うライブラリ。

- 直下: タイルセットのデータセット（Queria の [maps](https://queria.io/datasets/queria/maps)）。背景地図（`basemap`）と、地域コードで塗り分ける境界（`boundaries`）の PMTiles を毎月作り直す
- `packages/maps/`: npm の [@queria-io/maps](packages/maps/README.md)。Google Maps の JavaScript API と同じ使い方で日本の地図を出すライブラリ
- `worker/`: maps.queria.io の Worker（[worker/README.md](worker/README.md)）

筆のポリゴンは `parcel` タイルセットの `parcel` レイヤー（ズーム 14 のみ）から取得できます。属性は `id`・`land_number`・`estimated`・`coverage`・`point_source`・`reason` です。`geocoder_coverage` タイルセットは、照合範囲を市区町村・小地域で集計した `city`・`small_area` レイヤーと、位置を示す `point` レイヤーを提供します。

`parcel` の PMTiles はズーム 6 の区画ごとに格納しています。`tilesets.tilesets` の `parcel` アセットにはレイヤー、出典、全体の範囲と、区画からアセットの SHA-256 を引く `sections` を収録しています。区画の PMTiles を直接読む場合は `tilesets.tileset_sections` から `6/x/y` の行を取得します。タイル URL は従来どおり TileJSON から取得できます。

`MAPS_TILESETS=parcel scripts/build.sh` は parcel の全区画を確認し、入力が同じ区画には公開中のアセットを使います。`MAPS_SECTIONS="6/56/25" scripts/build.sh` は指定した parcel の区画を作り直し、それ以外は公開中の区画を引き継ぎます。元データの読み取りは、指定区画と余白をすべて含む矩形に絞ります。既存の区画一覧がない状態では、全域を収録する初回ビルドに `MAPS_TILESETS=parcel` を使います。
