import type { Store } from "@queria-io/fdl";
import { describe, expect, it } from "vitest";

import { cachedStore } from "../src";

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
