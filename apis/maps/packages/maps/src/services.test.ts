import { afterEach, expect, it, vi } from "vitest";
import { findIsochrone, findRoute, type Isochrone, type Route } from "./services.js";

const start = { latitude: 35.681, longitude: 139.767 };
const end = { latitude: 35.6852, longitude: 139.7528 };

afterEach(() => {
  vi.unstubAllGlobals();
});

it("returns road distances and the distance from each input to the road in meters", async () => {
  const route: Route = {
    type: "Feature",
    geometry: { type: "LineString", coordinates: [[139.767, 35.681], [139.7528, 35.6852]] },
    properties: {
      mode: "walk",
      minutes: 17.5,
      distance: 1400,
      legs: [{ minutes: 17.5, distance: 1400, coordinates: 2 }],
      points: [{ ...start, snap_distance: 0 }, { ...end, snap_distance: 4 }],
    },
  };
  vi.stubGlobal("fetch", async () => Response.json(route));

  const { properties } = await findRoute([start, end]);
  expect(properties.distance).toBe(1400);
  expect(properties.legs[0].distance).toBe(1400);
  expect(properties.points.map((p) => p?.snap_distance)).toEqual([0, 4]);
});

it("returns the isochrone grid spacing in meters", async () => {
  const area: Isochrone = {
    type: "Feature",
    geometry: { type: "MultiPolygon", coordinates: [] },
    properties: { mode: "walk", minutes: 10, spacing: 30 },
  };
  vi.stubGlobal("fetch", async () => Response.json(area));

  const { properties } = await findIsochrone(start, { minutes: 10 });
  expect(properties.spacing).toBe(30);
});
