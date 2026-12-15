// Calls to Queria's APIs that the map uses: place search (places.queria.io) and routes (routes.queria.io).
import { places, type NearbyQuery, type Suggestion } from "@queria-io/client/places";

import type { Position } from "./position.js";

export const PLACES_ORIGIN = "https://places.queria.io";
export const ROUTES_ORIGIN = "https://routes.queria.io";

/** A place the search found (a suggestion of places.queria.io) */
export type Place = Suggestion;

/** A nearby place with its distance from the center in meters. */
export type Near = Suggestion & { distance: number };

export type TravelMode = "walk" | "car";

/** A route: the line along the roads, with its time and length */
export type Route = GeoJSON.Feature<GeoJSON.LineString, { mode: TravelMode; minutes: number; distance_m: number }>;

/** The area reachable within some minutes */
export type Isochrone = GeoJSON.Feature<GeoJSON.MultiPolygon, { mode: TravelMode; minutes: number }>;

const withKey = (url: URL, key?: string): URL => {
  if (key) url.searchParams.set("key", key);
  return url;
};

const json = async <T>(res: Response): Promise<T> => {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? `${res.url}: ${res.status}`);
  }
  return res.json() as Promise<T>;
};

/** Use the same language as the search box and place cards. */
export const pageLanguage = (): "ja" | "en" => {
  const lang = globalThis.document?.documentElement.lang || globalThis.navigator?.language || "ja";
  return lang.toLowerCase().startsWith("ja") ? "ja" : "en";
};

// The client converts the response keys to camelCase. Check the list before using it.
const placeResults = <T extends Suggestion>(body: object): T[] => {
  if (!("results" in body) || !Array.isArray(body.results)) throw new Error("Expected an array of place results");
  return body.results;
};

/** Places, stations and addresses for words being typed, nearer ones first when `near` is given */
export const searchPlaces = async (
  q: string,
  { key, signal, near }: { key?: string; signal?: AbortSignal; near?: Position } = {},
): Promise<Place[]> => {
  const query = { q, language: pageLanguage(), latitude: near?.latitude, longitude: near?.longitude };
  return places({ key, api: PLACES_ORIGIN }).autocomplete(query, { signal }).then(placeResults<Suggestion>);
};

export const nearbyPlaces = (api: ReturnType<typeof places>, query: Omit<NearbyQuery, "language">): Promise<Near[]> =>
  api.nearby({ ...query, language: pageLanguage() }).then(placeResults<Near>);

/** The built-in card uses contact and brand. Custom renderers and click handlers receive all details. */
export const placeDetails = (api: ReturnType<typeof places>, id: string, allDetails = false) => {
  const include = allDetails ? "contact,industry,lines,photos,wikidata" : "contact,industry";
  const query = { language: pageLanguage(), include };
  return api.place(id, query);
};

/** The route through the points in order (2 to 10) */
export const findRoute = async (points: readonly Position[], { key, mode = "walk" }: { key?: string; mode?: TravelMode } = {}): Promise<Route> => {
  const res = await fetch(withKey(new URL(`${ROUTES_ORIGIN}/v1/route`), key), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ points: points.map(({ latitude, longitude }) => ({ latitude, longitude })), mode }),
  });
  return json<Route>(res);
};

/** The area from which the place can be reached within the minutes */
export const findIsochrone = async (center: Position, { key, minutes, mode = "walk" }: { key?: string; minutes: number; mode?: TravelMode }): Promise<Isochrone> => {
  const { latitude, longitude } = center;
  const url = withKey(new URL(`${ROUTES_ORIGIN}/v1/isochrone`), key);
  for (const [k, v] of Object.entries({ latitude, longitude, minutes, mode })) url.searchParams.set(k, String(v));
  return json<Isochrone>(await fetch(url));
};
