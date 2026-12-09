// Reading a Queria dataset (an FDL repository) by name. Workers never read R2 with the dataset's storage key:
// in production they read data.queria.io through the data-gateway service binding (entrypoint Internal),
// in pnpm dev the public URL, and when self-hosted a copy in their own R2 bucket under datasets/<dataset>/.
import {
  type HttpOptions,
  httpStore,
  openRef,
  r2Store,
  type Store,
  type Version,
} from "@queria-io/fdl-js";

import { Unavailable } from "./errors";

/** Bindings every API that reads a dataset has */
export type DataEnv = {
  /** Own R2 bucket with the dataset copied under datasets/<dataset>/ (self-hosting). If set, data.queria.io is not read */
  DATA?: R2Bucket;
  /** data.queria.io (Queria's data-gateway, entrypoint Internal) */
  DATA_GATEWAY?: Fetcher;
  /** Queria API token (optional secret). Sent when DATA_GATEWAY is absent */
  QUERIA_TOKEN?: string;
};

export type DataOrigin = { bucket: R2Bucket } | HttpOptions;

export const dataOriginOf = ({ DATA, DATA_GATEWAY, QUERIA_TOKEN }: DataEnv): DataOrigin =>
  DATA
    ? { bucket: DATA }
    : DATA_GATEWAY
      ? { fetch: (input, init) => DATA_GATEWAY.fetch(input, init) }
      : { headers: QUERIA_TOKEN ? { Authorization: `Bearer ${QUERIA_TOKEN}` } : {} };

export const datasetUrl = (dataset: string): string =>
  `https://data.queria.io/datasets/${dataset}/`;

/** The dataset's store. Read failures become Unavailable, so they are answered as `internal` */
export const datasetStore = (dataset: string, origin: DataOrigin): Store => {
  const store =
    "bucket" in origin
      ? r2Store(origin.bucket, `datasets/${dataset}/`)
      : httpStore(datasetUrl(dataset), origin);
  const unavailable = (cause: unknown): never => {
    throw new Unavailable(`cannot read the dataset ${dataset}`, { cause });
  };
  return {
    text: (key) => store.text(key).catch(unavailable),
    size: (key) => store.size(key).catch(unavailable),
    range: (key, offset, length) => store.range(key, offset, length).catch(unavailable),
  };
};

/** Objects that never change once written: data files and version files. refs and expired.json change */
export const immutable = (key: string): boolean =>
  key.endsWith(".parquet") ||
  key.startsWith("assets/") ||
  (key.startsWith("versions/") && !key.endsWith("/expired.json"));

/**
 * Keeps immutable objects in the colo's Cache API, so cold isolates do not fetch them again.
 * Kept for one day, the same as data.queria.io, because whether they may be read (frozen, made private) can change
 */
export const cachedStore = (
  store: Store,
  cache: Pick<Cache, "match" | "put">,
  base: string,
): Store => {
  const url = (kind: string, key: string, suffix = "") =>
    `${base}${kind}/${encodeURI(key)}${suffix}`;
  const match = (at: string) => cache.match(at).catch(() => undefined);
  const put = (at: string, body: string | ArrayBuffer) =>
    cache
      .put(at, new Response(body, { headers: { "cache-control": "public, max-age=86400" } }))
      .catch(() => {});
  return {
    text: async (key) => {
      if (!immutable(key)) return store.text(key);
      const at = url("text", key);
      const hit = await match(at);
      if (hit) return hit.text();
      const text = await store.text(key);
      // A missing object is not kept, or it would read as "" next time
      if (text !== null) await put(at, text);
      return text;
    },
    size: (key) => store.size(key),
    range: async (key, offset, length) => {
      if (!immutable(key)) return store.range(key, offset, length);
      const at = url("range", key, `?offset=${offset}&length=${length}`);
      const hit = await match(at);
      if (hit) return hit.arrayBuffer();
      const bytes = await store.range(key, offset, length);
      await put(at, bytes);
      return bytes;
    },
  };
};

/** The version name in answers: <name>-<date>-<first 8 of the id> */
export const versionName = (name: string, v: Version): string =>
  `${name}-${v.record.created_at.slice(0, 10).replaceAll("-", "")}-${v.record.id.slice(0, 8)}`;

/**
 * Follows refs/heads/main. Answers with the version it knows and re-reads refs in waitUntil, so a Sync
 * that moves main is picked up without a deploy. If re-reading fails, the known version stays.
 * `open` derives what the API keeps per version (open tables, file lists); it runs once per version
 */
export const followMain = <T>(store: Store, open: (v: Version) => T) => {
  const main = openRef(store, "refs/heads/main");
  let last: { id: string; value: T } | undefined;
  return async (
    waitUntil?: (p: Promise<unknown>) => void,
  ): Promise<{ version: Version; value: T }> => {
    const version = await main.current();
    waitUntil?.(main.refresh().catch(console.error));
    if (last?.id !== version.record.id) last = { id: version.record.id, value: open(version) };
    return { version, value: last.value };
  };
};
