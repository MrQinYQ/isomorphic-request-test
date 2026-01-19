import type { CacheEntry, SerializedCacheEntry, StandardResponse } from "./types";

const requestCache = new Map<string, CacheEntry<unknown>>();

export const cache = {
  get<T>(key: string): CacheEntry<T> | undefined {
    return requestCache.get(key) as CacheEntry<T> | undefined;
  },
  set<T>(key: string, entry: CacheEntry<T>): void {
    requestCache.set(key, entry as CacheEntry<unknown>);
  },
  delete(key: string): void {
    requestCache.delete(key);
  },
  clear(): void {
    requestCache.clear();
  },
  entries(): IterableIterator<[string, CacheEntry<unknown>]> {
    return requestCache.entries();
  }
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stableStringify = (value: unknown): string => {
  if (typeof value !== "object" || value === null) {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const entries = keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`);
  return `{${entries.join(",")}}`;
};

const normalizeHeaders = (headers?: HeadersInit): Record<string, string> | undefined => {
  if (!headers) {
    return undefined;
  }
  const result: Record<string, string> = {};
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      result[key] = value;
    });
    return result;
  }
  if (Array.isArray(headers)) {
    headers.forEach(([key, value]) => {
      result[key] = String(value);
    });
    return result;
  }
  return Object.keys(headers)
    .sort()
    .reduce<Record<string, string>>((acc, key) => {
      acc[key] = String(headers[key]);
      return acc;
    }, {});
};

const normalizeBody = (body: BodyInit | null | undefined): unknown => {
  if (!body) {
    return body;
  }
  if (typeof body === "string") {
    return body;
  }
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
    return body.toString();
  }
  if (body instanceof FormData) {
    const entries = Array.from(body.entries()).map(([key, value]) => [key, String(value)] as const);
    return entries.sort(([a], [b]) => a.localeCompare(b));
  }
  if (body instanceof Blob || body instanceof ArrayBuffer) {
    return "[binary]";
  }
  return body;
};

export const createRequestCacheKey = (url: string, options: RequestInit, params?: Record<string, unknown>): string => {
  const headers = normalizeHeaders(options.headers);
  const body = normalizeBody(options.body ?? null);
  const keyObject = {
    url,
    method: options.method ?? "GET",
    headers,
    body,
    params
  };
  return stableStringify(keyObject);
};

export const serializeCache = <T>(): Record<string, SerializedCacheEntry<T>> => {
  const snapshot: Record<string, SerializedCacheEntry<T>> = {};
  for (const [key, entry] of cache.entries()) {
    if (entry.data || entry.error) {
      snapshot[key] = {
        data: entry.data as StandardResponse<T> | undefined,
        error: entry.error
          ? {
              name: entry.error.name,
              message: entry.error.message
            }
          : undefined
      };
    }
  }
  return snapshot;
};

export const restoreCache = <T>(snapshot: Record<string, SerializedCacheEntry<T>>): void => {
  Object.entries(snapshot).forEach(([key, entry]) => {
    cache.set<T>(key, {
      data: entry.data,
      error: entry.error ? new Error(entry.error.message) : undefined,
      ssr: true
    });
  });
};
