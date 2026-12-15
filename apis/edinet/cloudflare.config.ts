// Worker の設定。--mode で出し先を選ぶ
// - 指定なし (cf deploy・cf build は production): 本番 (edinet.queria.io)
// - stg: stg (edinet.stg.queria.io)。pnpm run deploy:stg
// - development: 手元の開発 (pnpm dev)。cf dev の既定
// - self-host: 自分の Cloudflare アカウントへのデプロイ (pnpm self-host)
import { bindings, defineConfig } from "cf/config";

const compatibilityDate = "2025-12-01";
const entrypoint = "src/index.ts";
// 有報の表。data.queria.io/datasets/queria/edinet/ の refs/heads/main が指すバージョンを読む (src/data.ts)
const DATASET = bindings.text("queria/edinet");
// data.queria.io は同じゾーンの Worker route なので、fetch ではなくサービスバインディングで呼ぶ。
// entrypoint の Internal は Queria の API の Worker 用の入口で、トークンなしで公開データを読める
const DATA_GATEWAY = bindings.worker({ worker: "queria-data-gateway", exportName: "Internal" });
// 呼び出しのログ (URL に会社のコードが入る) は残さない
const observability = {
  enabled: true,
  headSamplingRate: 1,
  logs: { invocationLogs: false },
  issues: { enabled: true },
};

export default defineConfig(({ mode }) => {
  switch (mode) {
    // stg のキーの照合は queria-api-keys-stg。
    // データは本番と同じ data.queria.io の公開データセットを読むだけ。workers.dev と preview URL は出さない (入口は stg のドメインだけ)
    case "stg":
      return {
        worker: {
          name: "queria-edinet-stg",
          compatibilityDate,
          entrypoint,
          workersDev: false,
          previewUrls: false,
          observability,
          domains: ["edinet.stg.queria.io"],
          env: {
            DATASET,
            DATA_GATEWAY,
            KEYS: bindings.worker({ worker: "queria-api-keys-stg" }),
          },
        },
      };
    // データセットは data.queria.io を公開の URL から HTTP の Range で読む。上限は IP ごとに 1 分 300 回のファイルの読み。
    // secret の QUERIA_TOKEN に Queria の API トークンを入れると、トークンごとに 1 分 3,000 回になる。API キーの照合 (KEYS) は置かない
    case "development":
    case "self-host":
      return {
        worker: {
          name: "edinet",
          compatibilityDate,
          entrypoint,
          workersDev: true,
          env: { DATASET },
        },
      };
    case undefined:
    case "production":
    case "test":
      return {
        worker: {
          name: "queria-edinet",
          compatibilityDate,
          entrypoint,
          // edinet.queria.io で出す。workers.dev は計測用に残す
          workersDev: true,
          previewUrls: false,
          observability,
          domains: ["edinet.queria.io"],
          env: {
            DATASET,
            DATA_GATEWAY,
            // API キーの照合と回数の上限 (@queria-io/api-kit)。queria.io の queria-api-keys
            KEYS: bindings.worker({ worker: "queria-api-keys" }),
          },
        },
      };
    // 知らない mode (打ち間違い) で本番の Worker を出さない
    default:
      throw new Error(`Unknown mode: ${mode}`);
  }
});
