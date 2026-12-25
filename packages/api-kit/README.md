# @queria-io/api-kit

Shared parts of the API Workers in this repository. It is not published to npm: each API depends on it as `"@queria-io/api-kit": "workspace:*"`, and Wrangler bundles its TypeScript sources.

- `apiApp(api)`: a Hono app with the shared error shape `{"error": {"code", "message"}}`, CORS and the API key check on `/v1/*`
- `rows`, `UnitsOf`: count the rows of a batch call as units
- `ApiError`, `Unavailable`, `ERROR_STATUS`: errors and their HTTP status
- `ErrorSchema`, `SourceSchema`: OpenAPI schemas every API uses
- `encodeCursor`, `decodeCursor`: opaque page cursors (`cursor` in, `next_cursor` out)
- `datasetStore`, `dataOriginOf`, `cachedStore`, `followMain`, `followMainAsync`, `assetSource`, `versionName`: read a Queria dataset by name from data.queria.io (or your own R2 copy) and follow `refs/heads/main`, or a version ID to pin. `followMainAsync` keeps only finished loads, so a load started by a request that was cut off is never shared. `cachedStore` keeps immutable objects in the colo for a day, and refs, `fdl.json`, `expired.json` and missing objects for 60 seconds

## Counting batch calls

A batch call counts as many units as the rows it carries. List the batch paths in `units`, each with a function that returns the number of rows from the JSON body and the query. `rows(list, max)` is the length of `list` when it has 1 to `max` rows. A call the handler refuses (no rows, too many rows, a body that is not JSON) counts as 1. A body larger than 1 MiB is refused with `payload_too_large`.

```ts
import { apiApp, rows } from "@queria-io/api-kit";

const app = apiApp("geocoder", undefined, {
  units: {
    "/v1/forward/batch": (body, query) => rows(body.addresses ?? query.getAll("address"), 25),
  },
});
```

## Unknown parameters

Routes registered with `apiApp(...).openapi` accept the query names in `request.query`, plus `key` for browser keys and `session` on GET paths listed in `sessionPaths`. Without a query schema, only the applicable shared names are allowed. JSON request objects are strict, including objects inside arrays. Use `z.record` for maps with dynamic keys.

For example, sending `limt=5` instead of `limit=5` returns HTTP 400 with `{"error":{"code":"invalid_request","message":"Unknown parameter: limt"}}`.

In a hand-written handler, call `rejectUnknown` before reading values. It checks one level and throws an `ApiError` that `apiApp` converts to the same response.

```ts
import { rejectUnknown } from "@queria-io/api-kit";

rejectUnknown(new URL(request.url).searchParams, ["q", "limit"]);
rejectUnknown(body, ["center", "radius"]);
rejectUnknown(body.center, ["latitude", "longitude"]);
```

The helper automatically allows `key` only for `URLSearchParams`. Include `session` in the allowed list on session paths.

## License

MIT
