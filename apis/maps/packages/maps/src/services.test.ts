import { places } from "@queria-io/client/places";
import { afterEach, expect, it, vi } from "vitest";
import { nearbyPlaces, searchPlaces } from "./services.js";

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
