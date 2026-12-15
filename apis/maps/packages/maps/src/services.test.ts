import { places } from "@queria-io/client/places";
import { afterEach, expect, it, vi } from "vitest";
import { nearbyPlaces, placeDetails, searchPlaces } from "./services.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reads autocomplete results through the client", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ results: [{ name: "東京駅", place_id: "station" }] }));
  await expect(searchPlaces("東京", { key: "qa_test" })).resolves.toEqual([{ name: "東京駅", placeId: "station" }]);
});

it("reads nearby results with their distances through the client", async () => {
  const api = places({ key: "qa_test", fetch: async () => Response.json({ results: [{ name: "東京駅", distance_m: 37 }] }) });
  const found = await nearbyPlaces(api, { latitude: 35.681, longitude: 139.767 });
  expect(found).toEqual([{ name: "東京駅", distanceM: 37 }]);
});

it("distinguishes an empty list from a missing list", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ results: [] }));
  await expect(searchPlaces("東京", { key: "qa_test" })).resolves.toEqual([]);
  vi.stubGlobal("fetch", async () => Response.json({}));
  await expect(searchPlaces("東京", { key: "qa_test" })).rejects.toThrow("Expected an array of place results");
});

it.each([
  ["en-US", "ja-JP", "en"],
  ["ja-JP", "en-US", "ja"],
  ["", "en-US", "en"],
  ["", "ja-JP", "ja"],
])("uses page lang '%s' or browser language %s for all place requests", async (lang, browser, expected) => {
  vi.stubGlobal("document", { documentElement: { lang } });
  vi.stubGlobal("navigator", { language: browser });
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push(url);
    return Response.json(url.pathname.startsWith("/v1/places/") ? { place: { name: "東京駅" } } : { results: [] });
  });
  const api = places({ key: "qa_test" });
  await searchPlaces("東京", { key: "qa_test", near: { latitude: 35.681, longitude: 139.767 } });
  await nearbyPlaces(api, { latitude: 35.681, longitude: 139.767 });
  await placeDetails(api, "station");
  expect(requests.map((url) => [url.pathname, url.searchParams.get("language")])).toEqual([
    ["/v1/autocomplete", expected],
    ["/v1/nearby", expected],
    ["/v1/places/station", expected],
  ]);
});
