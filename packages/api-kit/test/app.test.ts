import { validator } from "hono/validator";
import { describe, expect, it } from "vitest";

import {
  apiApp,
  ApiError,
  decodeCursor,
  encodeCursor,
  type KeyService,
  keyOf,
  tierOf,
  Unavailable,
} from "../src";

const keys = (
  result: Awaited<ReturnType<KeyService["check"]>>,
  seen: unknown[] = [],
): KeyService => ({
  check: async (input) => {
    seen.push(input);
    return result;
  },
});

const appWith = (service?: KeyService) => {
  const app = apiApp<{ Bindings: { KEYS?: KeyService } }>("places");
  app.get("/v1/ok", (c) => c.json({ ok: true, tier: tierOf(c) }));
  app.get("/v1/own", () => {
    throw new ApiError("job_running", "A job is running", 409);
  });
  app.post(
    "/v1/json",
    validator("json", (v) => v),
    (c) => c.json(c.req.valid("json")),
  );
  app.get("/v1/down", () => {
    throw new Unavailable("x");
  });
  return (path: string, init?: RequestInit) => app.request(path, init, { KEYS: service });
};

describe("keyOf", () => {
  it("prefers the Bearer header to the key query", () => {
    const r = new Request("https://x/v1?key=qa_q", { headers: { Authorization: "Bearer qa_h" } });
    expect(keyOf(r)).toEqual({ key: "qa_h", place: "header" });
  });
  it("tells a key in the query", () => {
    expect(keyOf(new Request("https://x/v1?key=qa_q"))).toEqual({ key: "qa_q", place: "query" });
    expect(keyOf(new Request("https://x/v1"))).toBeNull();
  });
});

describe("apiApp", () => {
  it("passes the key, where it came from and the API to the check", async () => {
    const seen: unknown[] = [];
    const res = await appWith(keys({ ok: true, tier: "free" }, seen))(
      "/v1/ok?key=qa_1&session=abc-1234",
    );
    expect(await res.json()).toEqual({ ok: true, tier: "free" });
    expect(seen[0]).toMatchObject({ api: "places", key: "qa_1", place: "query" });
    expect(seen[0]).not.toHaveProperty("session");
  });
  it("answers a refused key with its code and Retry-After", async () => {
    const res = await appWith(
      keys({ ok: false, status: 429, code: "rate_limited", message: "Too many", retryAfter: 30 }),
    )("/v1/ok");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(await res.json()).toEqual({ error: { code: "rate_limited", message: "Too many" } });
  });
  it("answers own codes, unavailable data and unknown paths in the shared shape", async () => {
    const call = appWith();
    expect((await call("/v1/own")).status).toBe(409);
    const down = await call("/v1/down");
    expect(down.status).toBe(500);
    expect(await down.json()).toEqual({
      error: { code: "internal", message: "Cannot read the data" },
    });
    expect((await call("/v1/none")).status).toBe(404);
    const bad = await call("/v1/json", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    expect(bad.status).toBe(400);
  });
});

describe("invalidMessage", () => {
  it("words invalid input as the API says", async () => {
    const { createRoute, z } = await import("@hono/zod-openapi");
    const app = apiApp("t", (issues, path) => `${path}: ${issues.length} bad`);
    app.openapi(
      createRoute({
        method: "get",
        path: "/q",
        request: { query: z.object({ n: z.string().regex(/^\d+$/) }) },
        responses: { 200: { description: "ok" } },
      }),
      (c) => c.text("ok"),
    );
    const response = await app.request("/q?n=x");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "invalid_request", message: "/q: 1 bad" },
    });
  });
});

describe("cursor", () => {
  const isPage = (v: unknown): v is { offset: number } =>
    typeof v === "object" && v !== null && typeof (v as { offset: unknown }).offset === "number";
  it("reads back what it wrote", () => {
    expect(decodeCursor(encodeCursor({ offset: 20, q: "東京" }), isPage)).toEqual({
      offset: 20,
      q: "東京",
    });
  });
  it("refuses a cursor it did not write", () => {
    expect(() => decodeCursor("not-json", isPage)).toThrow(ApiError);
  });
});

describe("revOf", () => {
  it("follows main unless a version is set", async () => {
    const { revOf } = await import("../src");
    expect(revOf({})).toBe("refs/heads/main");
    expect(revOf({ DATA_VERSION: "0190abcd" })).toBe("0190abcd");
  });
});
