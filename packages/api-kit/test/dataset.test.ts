import type { Store } from "@queria-io/fdl";
import { describe, expect, it } from "vitest";

import { cachedStore, datasetStore, Unavailable } from "../src";

const memoryCache = () => {
  const kept = new Map<string, Response>();
  return {
    kept,
    match: async (at: RequestInfo | URL) => kept.get(String(at))?.clone(),
    put: async (at: RequestInfo | URL, res: Response) => {
      kept.set(String(at), res.clone());
    },
  };
};

const countingStore = (objects: Record<string, string>) => {
  const reads: string[] = [];
  const store: Store = {
    text: async (key) => {
      reads.push(key);
      return objects[key] ?? null;
    },
    size: async () => null,
    range: async () => new ArrayBuffer(0),
  };
  return { store, reads };
};

describe("cachedStore", () => {
  it("keeps refs for 60 seconds and version files for a day", async () => {
    const cache = memoryCache();
    const { store, reads } = countingStore({
      "refs/heads/main": "v1",
      "versions/v1/tables.json": "{}",
    });
    const cached = cachedStore(store, cache, "https://fdl.invalid/");
    await cached.text("refs/heads/main");
    await cached.text("refs/heads/main");
    await cached.text("versions/v1/tables.json");
    await cached.text("versions/v1/tables.json");
    expect(reads).toEqual(["refs/heads/main", "versions/v1/tables.json"]);
    const ttl = (key: string) =>
      cache.kept.get(`https://fdl.invalid/text/${key}`)?.headers.get("cache-control");
    expect(ttl("refs/heads/main")).toBe("public, max-age=60");
    expect(ttl("versions/v1/tables.json")).toBe("public, max-age=86400");
  });

  it("keeps that a changing object is missing, but not a missing immutable one", async () => {
    const { store, reads } = countingStore({});
    const cached = cachedStore(store, memoryCache(), "https://fdl.invalid/");
    expect(await cached.text("versions/v1/expired.json")).toBeNull();
    expect(await cached.text("versions/v1/expired.json")).toBeNull();
    expect(await cached.text("versions/v1/tables.json")).toBeNull();
    expect(await cached.text("versions/v1/tables.json")).toBeNull();
    expect(reads).toEqual([
      "versions/v1/expired.json",
      "versions/v1/tables.json",
      "versions/v1/tables.json",
    ]);
  });
});

/** 呼ばれた URL とヘッダーを覚え、status を返す fetch */
const recording = (status: number) => {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) });
    return new Response(status === 200 ? "01a22a7f" : null, { status });
  };
  return { calls, fetch };
};

describe("datasetStore", () => {
  it("data.queria.io のデータセットの URL を、渡したヘッダーを付けて読む", async () => {
    const { calls, fetch } = recording(200);
    const store = datasetStore("queria/places", {
      fetch,
      headers: { Authorization: "Bearer qk_test" },
    });
    expect(await store.text("refs/heads/main")).toBe("01a22a7f");
    expect(calls[0]?.url).toBe("https://data.queria.io/datasets/queria/places/refs/heads/main");
    expect(calls[0]?.headers.get("Authorization")).toBe("Bearer qk_test");
  });

  it("自分の R2 バケットを渡すと、datasets/<データセット>/ の下を読み、data.queria.io は読まない", async () => {
    const keys: string[] = [];
    const bucket = {
      head: async () => null,
      get: async (key: string) => {
        keys.push(key);
        return { text: async () => "01a22a7f" };
      },
    } as unknown as R2Bucket;
    const store = datasetStore("queria/places", { bucket });
    expect(await store.text("refs/heads/main")).toBe("01a22a7f");
    expect(keys).toEqual(["datasets/queria/places/refs/heads/main"]);
  });

  it.each([401, 403, 429, 503])("%i は Unavailable にする", async (status) => {
    const { fetch } = recording(status);
    const store = datasetStore("queria/places", { fetch });
    await expect(store.range("data/a.parquet", 0, 8)).rejects.toBeInstanceOf(Unavailable);
  });
});
