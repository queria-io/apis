# CLAUDE.md

Queria の EDINET の API (edinet.queria.io)。EDINET コード・証券コード・法人番号で会社を引き、`queria/edinet` の会社ごとの表 (財務・指標・セグメント・大株主など) の行を返す Cloudflare Worker。応答の形とデータの読み方は [DESIGN.md](DESIGN.md) が正。

- API で値を計算しない。項目や指標を増やすときはデータセット (queria-io/dataset-edinet) の列を増やす。表を増やすときは `src/resources.ts` に 1 行足す
- EDINET 以外のデータと合わせた会社のまとめは、プロファイル API (apis/profile) の役目なので、ここには入れない
- データセットの Parquet は data.queria.io からデータセットの名前で Range で読む (`@queria-io/fdl`、R2 のバインディングでは読まない)。表の並び (edinet_code の順) と行グループ (2,048 行) は dataset-edinet の `dbt_project.yml` と各モデルの末尾の `order by` が決めるので、片方だけ変えない
- 応答の形を変えたら `src/openapi.ts` も同じ PR で直す
- `pnpm test`・`pnpm typecheck`・`pnpm check` を通してから PR を出す
- `main` への直接コミットはしない。PR にして出し、マージは人間が行う。コミットメッセージは Conventional Commits

```bash
pnpm install
pnpm test && pnpm typecheck && pnpm check
uv run --with duckdb python test/make-fixture.py   # テストのデータを作り直す
```
