import {
  apiRequest,
  apiRequestBlob,
  toQuery,
  type ApiBlobResponse,
} from "@/lib/api/client";

/**
 * 用户端 API 封装。
 *
 * 所有请求固定 `scope: "user"`，避免页面漏传 scope 后误用 Admin JWT。
 * 路径均为 `/api/v1` 下的相对路径，例如 `/practice/questions`。
 */

export type LearnerQuery = Record<
  string,
  string | number | boolean | undefined | null
>;

type LearnerRequestOptions = {
  timeoutMs?: number;
  signal?: AbortSignal;
  exposeErrorDetail?: boolean;
};

function withQuery(path: string, query?: LearnerQuery) {
  if (!query) return path;
  return `${path}${toQuery(query)}`;
}

export function learnerGet<T>(
  path: string,
  query?: LearnerQuery,
  options: LearnerRequestOptions = {},
): Promise<T> {
  return apiRequest<T>(withQuery(path, query), {
    scope: "user",
    ...options,
  });
}

export function learnerPost<T>(
  path: string,
  body?: unknown,
  options: LearnerRequestOptions = {},
): Promise<T> {
  return apiRequest<T>(path, {
    method: "POST",
    scope: "user",
    body: body === undefined ? undefined : JSON.stringify(body),
    ...options,
  });
}

export function learnerPut<T>(
  path: string,
  body?: unknown,
  options: LearnerRequestOptions = {},
): Promise<T> {
  return apiRequest<T>(path, {
    method: "PUT",
    scope: "user",
    body: body === undefined ? undefined : JSON.stringify(body),
    ...options,
  });
}

export function learnerBlob(
  path: string,
  init: RequestInit & LearnerRequestOptions = {},
): Promise<ApiBlobResponse> {
  const { timeoutMs, signal, exposeErrorDetail, ...fetchInit } = init;
  return apiRequestBlob(path, {
    ...fetchInit,
    scope: "user",
    timeoutMs,
    signal,
    exposeErrorDetail,
  });
}

