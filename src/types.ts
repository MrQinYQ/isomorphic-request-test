export interface StandardResponse<T> {
  code: number;
  data: T;
  message?: string;
  success?: boolean;
}

export type BeforeRequestHook = (
  url: string,
  options: IsomorphicRequestOptions
) => Promise<{ url: string; options: IsomorphicRequestOptions }> | { url: string; options: IsomorphicRequestOptions };

export type AfterResponseHook<T> = (
  response: StandardResponse<T>
) => Promise<StandardResponse<T>> | StandardResponse<T>;

export interface IsomorphicRequestHooks<T = unknown> {
  beforeRequest?: BeforeRequestHook[];
  afterResponse?: AfterResponseHook<T>[];
}

export interface IsomorphicRequestConfig<T = unknown> {
  fetch?: typeof fetch;
  publicDomain?: string;
  privateDomain?: string;
  hooks?: IsomorphicRequestHooks<T>;
  clientRetry?: boolean | ((response: StandardResponse<T>) => boolean);
  cacheKeyStrategy?: "request" | "id";
}

export interface IsomorphicRequestOptions extends RequestInit {
  params?: Record<string, unknown>;
  timeoutMs?: number;
}

export interface UseIsomorphicRequestOptions extends IsomorphicRequestOptions {
  throwPromise?: boolean;
  throwPromiseOnReload?: boolean;
}

export interface UseIsomorphicRequestResult<T> {
  data: T | null;
  isLoading: boolean;
  error: Error | null;
  reloadData: (nextOptions?: Partial<IsomorphicRequestOptions>, throwPromise?: boolean) => void;
}

export interface CacheEntry<T> {
  data?: StandardResponse<T>;
  error?: Error;
  promise?: Promise<StandardResponse<T>>;
  ssr?: boolean;
  retried?: boolean;
}

export interface SerializedCacheEntry<T> {
  data?: StandardResponse<T>;
  error?: { name: string; message: string };
}
