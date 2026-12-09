// Reading a Queria dataset (an FDL repository) by name. Workers never read R2 with the dataset's storage key:
// in production they read data.queria.io through the data-gateway service binding (entrypoint Internal),
// in pnpm dev the public URL, and when self-hosted a copy in their own R2 bucket under datasets/<dataset>/.
import {
  type HttpOptions,
  httpStore,
  open as openVersion,
  openRef,
  r2Store,
  type Ref,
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
 * Follows a ref of the dataset, refs/heads/main unless `rev` says otherwise. Answers with the version it
 * knows and re-reads the ref in waitUntil, so a Sync that moves the ref is picked up without a deploy.
 * If re-reading fails, the known version stays.
 *
 * `rev` pins the data: a full ref ("refs/tags/2026-12") is followed like main, anything else (a version ID)
 * is read once and never changes. Pin a version while a dataset's tables or columns are renamed, so the
 * Worker keeps reading the old shape until the version that reads the new one is deployed.
 * `open` derives what the API keeps per version (open tables, file lists); it runs once per version
 */
export const followMain = <T>(
  store: Store,
  open: (v: Version) => T,
  rev: string = "refs/heads/main",
) => {
  const ref = rev.startsWith("refs/") ? openRef(store, rev) : pinned(store, rev);
  let last: { id: string; value: T } | undefined;
  return async (
    waitUntil?: (p: Promise<unknown>) => void,
  ): Promise<{ version: Version; value: T }> => {
    const version = await ref.current();
    waitUntil?.(ref.refresh().catch(console.error));
    const kept =
      last?.id === version.record.id ? last : { id: version.record.id, value: open(version) };
    last = kept;
    return { version, value: kept.value };
  };
};

/** A version read once by its ID. Refreshing does nothing. A failed read is tried again on the next call */
const pinned = (store: Store, id: string): Pick<Ref, "current" | "refresh"> => {
  let read: Promise<Version> | undefined;
  return {
    current: () => {
      read ??= openVersion(store, id).catch((e: unknown) => {
        read = undefined;
        throw e;
      });
      return read;
    },
    refresh: async () => {},
  };
};

/** The version to read, from the API's DATA_VERSION setting. Unset follows refs/heads/main */
export const revOf = (env: { DATA_VERSION?: string }): string =>
  env.DATA_VERSION || "refs/heads/main";
