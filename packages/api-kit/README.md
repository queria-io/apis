# @queria-io/api-kit

Shared parts of the API Workers in this repository. It is not published to npm: each API depends on it as `"@queria-io/api-kit": "workspace:*"`, and Wrangler bundles its TypeScript sources.

- `apiApp(api)`: a Hono app with the shared error shape `{"error": {"code", "message"}}`, CORS and the API key check on `/v1/*`
- `ApiError`, `Unavailable`, `ERROR_STATUS`: errors and their HTTP status
- `ErrorSchema`, `SourceSchema`: OpenAPI schemas every API uses
- `encodeCursor`, `decodeCursor`: opaque page cursors (`cursor` in, `next_cursor` out)
- `datasetStore`, `dataOriginOf`, `cachedStore`, `followMain`, `versionName`: read a Queria dataset by name from data.queria.io (or your own R2 copy) and follow `refs/heads/main`. `cachedStore` keeps immutable objects in the colo for a day, and refs, `fdl.json`, `expired.json` and missing objects for 60 seconds

## License

MIT
