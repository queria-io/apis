// 応答の出典 (source)。ほかの Queria の API と同じ { dataset, version, attribution } の形で、応答の頂上に置く。
// 文言は queria-io/dataset-edinet の tabledoc.yml にある出典と同じにする
import type { Data } from "./data";

export const DATASET = "queria/edinet";

export const ATTRIBUTION =
  "出典：金融庁 EDINET（書類一覧 API・書類取得 API・EDINETコードリスト・ファンドコードリスト）。Queria が加工したもので、提供情報の最新性、正確性、完全性等が保証されたものではありません。";

export type Source = { dataset: string; version: string; attribution: string };

export const sourceOf = (data: Data): Source => ({
  dataset: DATASET,
  version: data.version,
  attribution: ATTRIBUTION,
});
