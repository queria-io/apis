# @queria-io/api-kit

Shared parts of Queria's API Workers (geocoder, places, routes, maps, analytics, deflator, company-resolver and others).

- `apiApp(api)`: a Hono app with the shared error shape `{"error": {"code", "message"}}`, CORS and the API key check on `/v1/*`
- `ApiError`, `Unavailable`, `ERROR_STATUS`: errors and their HTTP status
- `ErrorSchema`, `SourceSchema`: OpenAPI schemas every API uses
- `encodeCursor`, `decodeCursor`: opaque page cursors (`cursor` in, `next_cursor` out)
- `datasetStore`, `dataOriginOf`, `cachedStore`, `followMain`, `versionName`: read a Queria dataset by name from data.queria.io (or your own R2 copy) and follow `refs/heads/main`

## License

MIT
