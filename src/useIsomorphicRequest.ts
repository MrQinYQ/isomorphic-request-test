import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cache, createRequestCacheKey } from "./cache";
import type {
  IsomorphicRequestConfig,
  IsomorphicRequestOptions,
  StandardResponse,
  UseIsomorphicRequestOptions,
  UseIsomorphicRequestResult
} from "./types";
import { isClientRetryAllowed, isServerEnvironment, request } from "./request";

const isClient = (): boolean => !isServerEnvironment();

const getConfigValue = <T>(
  configOrGetter?: IsomorphicRequestConfig<T> | (() => IsomorphicRequestConfig<T>)
): IsomorphicRequestConfig<T> => {
  if (typeof configOrGetter === "function") {
    return configOrGetter();
  }
  return configOrGetter ?? {};
};

export function useIsomorphicRequest<T>(
  url: string,
  options: UseIsomorphicRequestOptions = {},
  configOrGetter?: IsomorphicRequestConfig<T> | (() => IsomorphicRequestConfig<T>)
): UseIsomorphicRequestResult<T> {
  const config = useMemo(() => getConfigValue(configOrGetter), [configOrGetter]);
  const cacheStrategy = config.cacheKeyStrategy ?? "request";
  const reactId = useId();
  const [version, setVersion] = useState(0);
  const optionsRef = useRef<UseIsomorphicRequestOptions>(options);
  const throwPromiseRef = useRef<boolean>(options.throwPromise ?? true);

  useEffect(() => {
    optionsRef.current = options;
    throwPromiseRef.current = options.throwPromise ?? true;
    setVersion((prev) => prev + 1);
  }, [options, url]);

  const computeKey = (): string => {
    if (cacheStrategy === "id") {
      return `id:${reactId}`;
    }
    return createRequestCacheKey(url, optionsRef.current, optionsRef.current.params);
  };

  const cacheKey = useMemo(() => computeKey(), [cacheStrategy, reactId, url, version]);

  const [, forceRender] = useState(0);
  const forceUpdate = () => forceRender((prev) => prev + 1);

  const ensureRequest = (key: string, force = false): void => {
    const entry = cache.get<T>(key);
    if (entry?.promise && !force) {
      return;
    }
    if (entry?.data && !force) {
      return;
    }
    const nextEntry = entry ?? {};
    const promise = request<T>(url, optionsRef.current, config)
      .then((response) => {
        const error = response.code === 0 ? undefined : new Error(response.message ?? "Request failed");
        cache.set<T>(key, {
          data: response,
          error,
          promise: undefined,
          ssr: nextEntry.ssr
        });
        forceUpdate();
        return response;
      })
      .catch((error) => {
        const response: StandardResponse<T> = {
          code: 1,
          data: null as T,
          message: error instanceof Error ? error.message : "Request failed",
          success: false
        };
        cache.set<T>(key, {
          data: response,
          error: error instanceof Error ? error : new Error(String(error)),
          promise: undefined,
          ssr: nextEntry.ssr
        });
        forceUpdate();
        return response;
      });
    cache.set<T>(key, {
      ...nextEntry,
      promise,
      ssr: nextEntry.ssr ?? isServerEnvironment()
    });
  };

  const entry = cache.get<T>(cacheKey);
  if (!entry?.data && !entry?.promise) {
    ensureRequest(cacheKey);
  }

  if (entry?.data && entry.data.code === -2 && entry.ssr && isClient() && !entry.retried) {
    if (isClientRetryAllowed(entry.data, config)) {
      cache.set<T>(cacheKey, { ...entry, data: undefined, error: undefined, retried: true });
      ensureRequest(cacheKey, true);
    } else {
      cache.set<T>(cacheKey, { ...entry, retried: true });
    }
  }

  const latestEntry = cache.get<T>(cacheKey);
  const response = latestEntry?.data ?? null;
  const error = latestEntry?.error ?? (response && response.code !== 0 ? new Error(response.message ?? "Request failed") : null);
  const isLoading = Boolean(latestEntry?.promise && !latestEntry?.data);

  if (throwPromiseRef.current && latestEntry?.promise) {
    throw latestEntry.promise;
  }

  useEffect(() => {
    if (latestEntry?.data || latestEntry?.error) {
      throwPromiseRef.current = false;
    }
  }, [latestEntry?.data, latestEntry?.error]);

  const reloadData = (nextOptions?: Partial<IsomorphicRequestOptions>, throwPromise?: boolean): void => {
    optionsRef.current = { ...optionsRef.current, ...(nextOptions ?? {}) };
    throwPromiseRef.current = throwPromise ?? options.throwPromiseOnReload ?? false;
    const nextKey = computeKey();
    cache.delete(cacheKey);
    ensureRequest(nextKey, true);
    setVersion((prev) => prev + 1);
  };

  return {
    data: response && response.code === 0 ? response.data : null,
    isLoading,
    error,
    reloadData
  };
}
