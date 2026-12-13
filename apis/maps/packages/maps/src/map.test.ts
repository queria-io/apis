import { describe, expect, it } from "vitest";
import { isPublicLayer, keepAdded, styleUrl } from "./map.js";
import { fromLngLat, lngLat } from "./position.js";

describe("styleUrl", () => {
  it("names a style of maps.queria.io, with the key", () => {
    expect(styleUrl()).toBe("https://maps.queria.io/v1/styles/light.json");
    expect(styleUrl("photo", "qa_x")).toBe("https://maps.queria.io/v1/styles/photo.json?key=qa_x");
  });

  it("asks for the public layers", () => {
    expect(styleUrl("light", undefined, ["zoning", "flood"])).toBe("https://maps.queria.io/v1/styles/light.json?layers=zoning%2Cflood");
  });

  it("keeps a style of your own as it is, without the key", () => {
    expect(styleUrl("https://example.com/style.json", "qa_x")).toBe("https://example.com/style.json");
    expect(styleUrl("/styles/mine.json", "qa_x")).toBe("/styles/mine.json");
  });
});

describe("lngLat", () => {
  it("turns { latitude, longitude } into [lng, lat] and back", () => {
    expect(lngLat({ latitude: 35.6, longitude: 139.7 })).toEqual([139.7, 35.6]);
    expect(fromLngLat({ lng: 139.7, lat: 35.6 })).toEqual({ latitude: 35.6, longitude: 139.7 });
  });
});

describe("isPublicLayer", () => {
  it("knows the layers of maps.queria.io", () => {
    expect(["zoning", "roads", "flood"].filter(isPublicLayer)).toEqual(["zoning", "flood"]);
  });
});

describe("keepAdded", () => {
  const style = (...ids: string[]) => ({
    version: 8 as const,
    sources: { base: { type: "vector" as const, url: "https://example.com/base.json" } },
    layers: ids.map((id) => ({ id, type: "background" as const })),
  });
  const drawn = (id: string, source: string) => ({ id, type: "fill" as const, source });

  it("keeps what was drawn, under the same label of the new style", () => {
    const previous = { ...style("land", "roads", "labels"), layers: [...style("land", "roads").layers, drawn("areas-fill", "areas"), ...style("labels").layers] };
    previous.sources = { ...previous.sources, areas: { type: "geojson", data: { type: "FeatureCollection", features: [] } } } as typeof previous.sources;
    const kept = keepAdded(previous, style("land-dark", "roads", "labels"), new Set(["land", "roads", "labels"]));
    expect(kept.layers.map((l) => l.id)).toEqual(["land-dark", "roads", "areas-fill", "labels"]);
    expect(Object.keys(kept.sources)).toEqual(["base", "areas"]);
  });

  it("puts what was drawn last on top when nothing of the style was above it", () => {
    const previous = { ...style("land"), layers: [...style("land").layers, drawn("route-line", "base")] };
    expect(keepAdded(previous, style("land"), new Set(["land"])).layers.map((l) => l.id)).toEqual(["land", "route-line"]);
  });

  it("drops nothing of the new style and adds nothing on the first style", () => {
    expect(keepAdded(undefined, style("land"), new Set())).toEqual(style("land"));
    expect(keepAdded(style("land", "old"), style("land", "new"), new Set(["land", "old"])).layers.map((l) => l.id)).toEqual(["land", "new"]);
  });
});
