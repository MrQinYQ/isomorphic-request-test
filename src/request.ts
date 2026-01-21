import type {
  AfterResponseHook,
  BeforeRequestHook,
  IsomorphicRequestConfig,
  IsomorphicRequestOptions,
  StandardResponse
} from "./types";

const isServer = (): boolean => typeof window === "undefined";

const isAbsoluteUrl = (url: string): boolean => /^https?:\/\//i.test(url);

const resolveDomain = (url: string, config: IsomorphicRequestConfig): string => {
  if (isAbsoluteUrl(url)) {
    return url;
  }
  if (isServer()) {
    return `${config.privateDomain || config.publicDomain || ""}${url}`;
  }
  return `${config.publicDomain || ""}${url}`;
};

const buildQuery = (params?: Record<string, unknown>): string => {
  if (!params) {
    return "";
  }
  const keys = Object.keys(params).sort();
  if (typeof URLSearchParams !== "undefined") {
    const searchParams = new URLSearchParams();
    keys.forEach((key) => {
      const value = params[key];
      if (value === undefined || value === null) {
        return;
      }
      searchParams.append(key, String(value));
    });
    const query = searchParams.toString();
    return query ? `?${query}` : "";
  }
  const query = keys
    .map((key) => {
      const value = params[key];
      if (value === undefined || value === null) {
        return null;
      }
      return `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`;
    })
    .filter((value): value is string => Boolean(value))
    .join("&");
  return query ? `?${query}` : "";
};

const applyBody = (options: IsomorphicRequestOptions): IsomorphicRequestOptions => {
  if (!options.body || typeof options.body === "string" || options.body instanceof FormData) {
    return options;
  }
  const contentType =
    options.headers && !(options.headers instanceof Headers)
      ? (options.headers as Record<string, string>)["Content-Type"] ||
        (options.headers as Record<string, string>)["content-type"]
      : undefined;
  if (contentType && contentType.includes("application/x-www-form-urlencoded") && typeof options.body === "object") {
    const entries = Object.entries(options.body as Record<string, unknown>)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
      .join("&");
    if (typeof URLSearchParams !== "undefined") {
      const params = new URLSearchParams(entries);
      return { ...options, body: params.toString() };
    }
    return { ...options, body: entries };
  }
  if (typeof options.body === "object") {
    return { ...options, body: JSON.stringify(options.body) };
  }
  return options;
};

const applyTimeout = (
  options: IsomorphicRequestOptions
): { options: IsomorphicRequestOptions; cleanup: () => void; timeoutMs?: number } => {
  if (!options.timeoutMs) {
    return { options, cleanup: () => undefined };
  }
  if (typeof AbortController === "undefined") {
    return { options, cleanup: () => undefined, timeoutMs: options.timeoutMs };
  }
  const controller = new AbortController();
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      const onAbort = () => controller.abort();
      options.signal.addEventListener("abort", onAbort, { once: true });
    }
  }
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
  return {
    options: { ...options, signal: controller.signal },
    cleanup: () => clearTimeout(timeout)
  };
};

const withTimeoutFallback = async <T>(promise: Promise<T>, timeoutMs?: number): Promise<T> => {
  if (!timeoutMs) {
    return promise;
  }
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error("Request timeout")), timeoutMs);
    })
  ]);
};

const runBeforeHooks = async (
  hooks: BeforeRequestHook[] | undefined,
  url: string,
  options: IsomorphicRequestOptions
): Promise<{ url: string; options: IsomorphicRequestOptions }> => {
  let current = { url, options };
  if (!hooks) {
    return current;
  }
  for (const hook of hooks) {
    current = await hook(current.url, current.options);
  }
  return current;
};

const runAfterHooks = async <T>(
  hooks: AfterResponseHook<T>[] | undefined,
  response: StandardResponse<T>
): Promise<StandardResponse<T>> => {
  let current = response;
  if (!hooks) {
    return current;
  }
  for (const hook of hooks) {
    current = await hook(current);
  }
  return current;
};

const normalizeResponse = <T>(
  response: unknown,
  fallback: StandardResponse<T>
): StandardResponse<T> => {
  if (response && typeof response === "object" && "code" in (response as Record<string, unknown>)) {
    return response as StandardResponse<T>;
  }
  return fallback;
};

export const request = async <T>(
  url: string,
  options: IsomorphicRequestOptions,
  config: IsomorphicRequestConfig<T>
): Promise<StandardResponse<T>> => {
  const resolvedUrl = resolveDomain(url, config);
  const query = buildQuery(options.params);
  const finalUrl = query ? `${resolvedUrl}${query}` : resolvedUrl;
  const fetchImpl = config.fetch ?? (globalThis.fetch as typeof fetch | undefined);
  if (!fetchImpl) {
    return {
      code: -1,
      data: null as T,
      message: "Fetch implementation is not available",
      success: false
    };
  }
  const { url: hookUrl, options: hookOptions } = await runBeforeHooks(
    config.hooks?.beforeRequest,
    finalUrl,
    applyBody(options)
  );
  const { options: timeoutOptions, cleanup, timeoutMs } = applyTimeout(hookOptions);
  try {
    const response = await withTimeoutFallback(fetchImpl(hookUrl, timeoutOptions), timeoutMs);
    const isSuccess = response.ok;
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    const fallback: StandardResponse<T> = {
      code: isSuccess ? 0 : isServer() ? -2 : 1,
      data: parsed as T,
      message: !isSuccess ? response.statusText : undefined,
      success: isSuccess
    };
    const normalized = normalizeResponse(parsed, fallback);
    return runAfterHooks(config.hooks?.afterResponse, normalized);
  } catch (error) {
    return runAfterHooks(config.hooks?.afterResponse, {
      code: isServer() ? -2 : 1,
      data: null as T,
      message: error instanceof Error ? error.message : "Request failed",
      success: false
    });
  } finally {
    cleanup();
  }
};

export const isClientRetryAllowed = <T>(
  response: StandardResponse<T>,
  config: IsomorphicRequestConfig<T>
): boolean => {
  if (response.code !== -2) {
    return false;
  }
  if (typeof config.clientRetry === "function") {
    return config.clientRetry(response);
  }
  return Boolean(config.clientRetry ?? true);
};

export const isServerEnvironment = isServer;
