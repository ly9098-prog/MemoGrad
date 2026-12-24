import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryObserver, useMutation, useQueryClient, type MutationFunctionContext } from "@tanstack/react-query";
import { learnerNotificationKeys, useMarkLearnerNotificationRead, useMarkLearnerNotificationUnread } from "./hooks";
import type { Notification } from "./types";

const identity = vi.hoisted(() => ({ userId: 123 as number | undefined }));
vi.mock("@/lib/auth/auth-store", () => ({
  useAuthStore: Object.assign((selector: (state: { learnerUser?: { id: number } }) => unknown) =>
    selector({ learnerUser: identity.userId === undefined ? undefined : { id: identity.userId } }), {
      getState: () => ({ accessMode: "user", learnerUser: identity.userId === undefined ? undefined : { id: identity.userId } }),
    }),
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-query")>(),
  useQueryClient: vi.fn(),
  useMutation: vi.fn(),
}));

const unread: Notification = {
  id: 7, title: "通知", body: "阅读正文", audience: "all",
  sent_at: "2026-12-23T12:00:00Z", is_read: false, read_at: null,
};
const read: Notification = { ...unread, is_read: true, read_at: "2026-12-23T13:00:00Z" };
const page = { items: [unread], page: 1, page_size: 10, total: 1, total_pages: 1 };
let client: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  identity.userId = 123;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(useQueryClient).mockReturnValue(client);
});
afterEach(() => client.clear());

function MutationProbe({ keepInList }: { keepInList?: boolean }) {
  useMarkLearnerNotificationRead(7, { keepInList });
  return null;
}

async function finishRead(keepInList?: boolean) {
  renderToStaticMarkup(createElement(MutationProbe, { keepInList }));
  const onSuccess = vi.mocked(useMutation).mock.calls.at(-1)?.[0].onSuccess;
  expect(onSuccess).toBeTypeOf("function");
  await onSuccess?.(read, undefined, undefined, {} as MutationFunctionContext);
}

describe("inline notification reading cache", () => {
  it("manual unread updates lists in place and refreshes the account badge", async () => {
    const key = learnerNotificationKeys.list(123, "all", 1);
    client.setQueryData(key, { ...page, items: [read] });
    const unreadKey = learnerNotificationKeys.list(123, "unread", 1);
    client.setQueryData(unreadKey, { ...page, items: [], total: 0, total_pages: 0 });
    client.setQueryData(learnerNotificationKeys.unreadCount(123), { unread_count: 0 });
    function Probe() { useMarkLearnerNotificationUnread(7); return null; }
    renderToStaticMarkup(createElement(Probe));
    const onSuccess = vi.mocked(useMutation).mock.calls.at(-1)?.[0].onSuccess;
    await onSuccess?.(unread, undefined, undefined, {} as MutationFunctionContext);
    expect(client.getQueryData(key)).toEqual(page);
    expect(client.getQueryData(unreadKey)).toEqual(page);
    expect(client.getQueryData(learnerNotificationKeys.detail(123, 7))).toEqual(unread);
    expect(client.getQueryState(learnerNotificationKeys.unreadCount(123))?.isInvalidated).toBe(true);
  });

  it("does not repopulate old-account caches from a late unread result", async () => {
    function Probe() { useMarkLearnerNotificationUnread(7); return null; }
    renderToStaticMarkup(createElement(Probe));
    const onSuccess = vi.mocked(useMutation).mock.calls.at(-1)?.[0].onSuccess;
    identity.userId = 456;
    await onSuccess?.(unread, undefined, undefined, {} as MutationFunctionContext);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
  it("keeps the message in the active unread list while updating its read state", async () => {
    const key = learnerNotificationKeys.list(123, "unread", 1);
    client.setQueryData(key, page);
    const fetchList = vi.fn().mockResolvedValue({ ...page, items: [], total: 0 });
    const observer = new QueryObserver(client, { queryKey: key, queryFn: fetchList, staleTime: Infinity });
    const unsubscribe = observer.subscribe(() => undefined);
    await finishRead(true);
    expect(fetchList).not.toHaveBeenCalled();
    expect(client.getQueryData(key)).toEqual({ ...page, items: [read] });
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    unsubscribe();
  });

  it("updates other cached pages and detail without changing another user's inbox", async () => {
    const allKey = learnerNotificationKeys.list(123, "all", 1);
    const otherKey = learnerNotificationKeys.list(456, "unread", 1);
    client.setQueryData(allKey, page);
    client.setQueryData(otherKey, page);
    client.setQueryData(learnerNotificationKeys.unreadCount(123), { unread_count: 1 });
    await finishRead(true);
    expect(client.getQueryData(allKey)).toEqual({ ...page, items: [read] });
    expect(client.getQueryData(otherKey)).toEqual(page);
    expect(client.getQueryData(learnerNotificationKeys.detail(123, 7))).toEqual(read);
    expect(client.getQueryState(learnerNotificationKeys.unreadCount(123))?.isInvalidated).toBe(true);
  });

  it("preserves the detail route's existing active-list refresh behavior", async () => {
    const key = learnerNotificationKeys.list(123, "unread", 1);
    client.setQueryData(key, page);
    const fetchList = vi.fn().mockResolvedValue({ ...page, items: [], total: 0 });
    const observer = new QueryObserver(client, { queryKey: key, queryFn: fetchList, staleTime: Infinity });
    const unsubscribe = observer.subscribe(() => undefined);
    await finishRead();
    expect(fetchList).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it("does not populate caches without a learner identity", async () => {
    identity.userId = undefined;
    await finishRead(true);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
});
