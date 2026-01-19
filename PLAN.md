# nine-request implementation plan

## Goals
- Provide a TypeScript, fetch-based isomorphic request layer with interceptors.
- Expose a React hook that supports Suspense-style Promise throwing and request de-duplication.
- Enable SSR cache serialization and CSR hydration to avoid duplicate requests.

## Key modules
- `src/types.ts`: shared types, StandardResponse, config, hook options/result.
- `src/cache.ts`: request cache, stable cache key, serialize/restore helpers.
- `src/request.ts`: domain resolution, interceptors, fetch wrapper, timeout handling.
- `src/useIsomorphicRequest.ts`: React hook logic (Suspense, reload, hydration retry).
- `src/index.ts`: public exports.

## Behaviors to implement
- SSR uses `privateDomain` (fallback to `publicDomain`); CSR uses `publicDomain`.
- `beforeRequest` and `afterResponse` interceptors run serially (async supported).
- Request errors return `StandardResponse` with non-zero code; SSR HTTP failures return `code = -2` for client retry.
- Cache key strategy: `request` (stable stringify of url + options) or `id` (React `useId`).
- Hydration serialization includes both `data` and `error` so client can render errors.
- Manual `reloadData` supports option overrides and optional Promise throwing.
