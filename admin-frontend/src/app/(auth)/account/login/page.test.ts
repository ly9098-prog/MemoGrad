import { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthToast } from "@/components/auth/auth-toast";
import { SliderCaptcha } from "@/components/security/slider-captcha";
import { PASSWORD_CHANGED_LOGIN_STORAGE_KEY } from "@/lib/auth/password-changed-prefill";
import LearnerLoginPage from "./page";

type Element = ReactElement<Record<string, unknown>>;

const harness = vi.hoisted(() => ({
  stateIndex: 0,
  states: [] as unknown[],
  effects: [] as Array<() => unknown>,
  routerReplace: vi.fn(),
  acceptLearnerLogin: vi.fn(),
  request: vi.fn(),
}));

vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useCallback: (callback: unknown) => callback,
  useEffect: (effect: () => unknown) => {
    harness.effects.push(effect);
  },
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => {
    const index = harness.stateIndex++;
    if (!(index in harness.states)) harness.states[index] = initial;
    const setter = vi.fn((value: unknown) => {
      harness.states[index] = typeof value === "function"
        ? (value as (current: unknown) => unknown)(harness.states[index])
        : value;
    });
    return [harness.states[index], setter];
  },
  useSyncExternalStore: (
    _subscribe: unknown,
    getSnapshot: () => unknown,
  ) => getSnapshot(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: harness.routerReplace }),
}));
vi.mock("@/lib/api/client", () => ({ apiRequest: harness.request }));
vi.mock("@/lib/auth/auth-store", () => ({
  useAuthStore: (select: (state: Record<string, unknown>) => unknown) => select({
    accessMode: null,
    acceptLearnerLogin: harness.acceptLearnerLogin,
  }),
}));
vi.mock("@/lib/auth/use-auth-bootstrap", () => ({
  useAuthBootstrap: () => undefined,
}));
vi.mock("@/lib/auth/wechat-web", () => ({
  useWechatWebEnabled: () => false,
  WECHAT_AUTH_ERRORS: {},
}));

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  };
}

function stubWindow(search = "") {
  const location = { search };
  vi.stubGlobal("window", {
    location,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setTimeout: vi.fn((callback: () => void) => {
      callback();
      return 0;
    }),
  });
  return location;
}

function renderPage() {
  harness.stateIndex = 0;
  harness.effects = [];
  return LearnerLoginPage() as Element;
}

function runEffects() {
  const pending = [...harness.effects];
  harness.effects = [];
  for (const effect of pending) effect();
}

function visit(node: unknown, callback: (element: Element) => void) {
  if (Array.isArray(node)) {
    node.forEach((child) => visit(child, callback));
    return;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return;
  callback(node);
  visit(node.props.children, callback);
}

function findElement(
  root: unknown,
  predicate: (element: Element) => boolean,
) {
  let found: Element | undefined;
  visit(root, (element) => {
    if (!found && predicate(element)) found = element;
  });
  return found;
}

function findById(root: unknown, id: string) {
  return findElement(root, (element) => element.props.id === id);
}

function findFormWithId(root: unknown, id: string) {
  return findElement(root, (element) => {
    if (element.type !== "form") return false;
    return Boolean(findById(element, id));
  });
}

function textContent(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  if (!isValidElement<Record<string, unknown>>(node)) return "";
  return textContent(node.props.children);
}

function findButton(root: unknown, label: string) {
  return findElement(
    root,
    (element) => element.type === "button" && textContent(element) === label,
  );
}

function changeInput(root: unknown, id: string, value: string) {
  const input = findById(root, id);
  expect(input).toBeDefined();
  (input!.props.onChange as (event: { target: { value: string } }) => void)({
    target: { value },
  });
}

function authToastMessage(root: unknown) {
  const toast = findElement(root, (element) => element.type === AuthToast);
  const value = toast?.props.toast as { message?: string } | null | undefined;
  return value?.message ?? null;
}

function openRegistration() {
  let tree = renderPage();
  const button = findButton(tree, "注册学习账号");
  expect(button).toBeDefined();
  (button!.props.onClick as () => void)();
  tree = renderPage();
  return tree;
}

beforeEach(() => {
  vi.clearAllMocks();
  harness.states = [];
  harness.stateIndex = 0;
  harness.effects = [];
  harness.request.mockReset().mockResolvedValue({
    challenge_id: "c".repeat(32),
    resend_after: 60,
  });
  vi.stubGlobal("sessionStorage", memoryStorage());
  vi.stubGlobal("localStorage", memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("learner login password-changed continuation", () => {
  it("consumes and clears the one-time account prefill without putting it in the URL", () => {
    const location = stubWindow("?password_changed=1&case=prefill");
    const storage = memoryStorage();
    storage.setItem(PASSWORD_CHANGED_LOGIN_STORAGE_KEY, "owner@example.test");
    vi.stubGlobal("sessionStorage", storage);
    const localStorage = memoryStorage();
    vi.stubGlobal("localStorage", localStorage);

    renderPage();
    runEffects();
    const tree = renderPage();

    expect(findById(tree, "learner-account")?.props.value).toBe("owner@example.test");
    expect(storage.getItem(PASSWORD_CHANGED_LOGIN_STORAGE_KEY)).toBeNull();
    expect(storage.removeItem).toHaveBeenCalledWith(PASSWORD_CHANGED_LOGIN_STORAGE_KEY);
    expect(location.search).toBe("?password_changed=1&case=prefill");
    expect(location.search).not.toContain("owner@example.test");
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(authToastMessage(tree)).toBe("登录密码已更新，请使用新密码重新登录。");
  });

  it("preserves an account the visitor already started typing", () => {
    stubWindow("?case=typed");
    const storage = memoryStorage();
    storage.setItem(PASSWORD_CHANGED_LOGIN_STORAGE_KEY, "owner@example.test");
    vi.stubGlobal("sessionStorage", storage);

    let tree = renderPage();
    changeInput(tree, "learner-account", "typed@example.test");
    tree = renderPage();
    runEffects();
    tree = renderPage();

    expect(findById(tree, "learner-account")?.props.value).toBe("typed@example.test");
    expect(storage.getItem(PASSWORD_CHANGED_LOGIN_STORAGE_KEY)).toBeNull();
  });

  it("safely falls back when no one-time prefill exists but still keeps the update notice", () => {
    stubWindow("?password_changed=1&case=fallback");
    const storage = memoryStorage();
    vi.stubGlobal("sessionStorage", storage);

    expect(() => {
      renderPage();
      runEffects();
    }).not.toThrow();
    const tree = renderPage();

    expect(findById(tree, "learner-account")?.props.value).toBe("");
    expect(storage.getItem).toHaveBeenCalledWith(PASSWORD_CHANGED_LOGIN_STORAGE_KEY);
    expect(authToastMessage(tree)).toBe("登录密码已更新，请使用新密码重新登录。");
  });
});

describe("learner registration password policy", () => {
  it("uses the relaxed 8-character policy and normalizes the username before requesting a code", async () => {
    stubWindow("?case=register");
    const tree = openRegistration();
    const labels: string[] = [];
    visit(tree, (element) => {
      if (element.type === "label") labels.push(textContent(element));
    });
    expect(labels).toContain("设置密码（至少 8 个字符）");
    expect(labels.some((label) => label.includes("至少 12 位"))).toBe(false);

    const passwordInput = findById(tree, "register-password");
    expect(passwordInput?.props.minLength).toBe(8);
    expect(passwordInput?.props.placeholder).toContain("至少 8 个字符");

    changeInput(tree, "register-username", "  ＬＥＡＲＮＥＲ_２０２６ ");
    changeInput(tree, "register-email", "learner@example.com");
    changeInput(tree, "register-password", "abcdefgh");
    changeInput(tree, "register-password-confirm", "abcdefgh");
    const checkbox = findElement(tree, (element) => element.type === "input" && element.props.type === "checkbox");
    expect(checkbox).toBeDefined();
    (checkbox!.props.onChange as (event: { target: { checked: boolean } }) => void)({
      target: { checked: true },
    });

    const ready = renderPage();
    const form = findFormWithId(ready, "register-username");
    expect(form).toBeDefined();
    (form!.props.onSubmit as (event: { preventDefault: () => void }) => void)({
      preventDefault: vi.fn(),
    });

    const captchaTree = renderPage();
    const slider = findElement(
      captchaTree,
      (element) => element.type === SliderCaptcha,
    );
    expect(slider?.props.email).toBe("learner@example.com");
    expect(slider?.props.purpose).toBe("register");
    (slider!.props.onVerified as (ticket: string) => void)("ticket");

    await vi.waitFor(() => {
      expect(harness.request).toHaveBeenCalledOnce();
    });
    const [url, options] = harness.request.mock.calls[0];
    expect(url).toBe("/auth/password/register/start");
    expect(JSON.parse(options.body)).toMatchObject({
      username: "LEARNER_2026",
      email: "learner@example.com",
      password: "abcdefgh",
      captcha_ticket: "ticket",
    });
  });

  it("rejects a short password before opening the captcha", () => {
    stubWindow("?case=short");
    const tree = openRegistration();
    changeInput(tree, "register-username", "learner");
    changeInput(tree, "register-email", "learner@example.com");
    changeInput(tree, "register-password", "1234567");
    changeInput(tree, "register-password-confirm", "1234567");

    const ready = renderPage();
    const form = findFormWithId(ready, "register-username");
    (form!.props.onSubmit as (event: { preventDefault: () => void }) => void)({
      preventDefault: vi.fn(),
    });
    const after = renderPage();

    expect(authToastMessage(after)).toBe("密码至少需要 8 个字符");
    expect(harness.request).not.toHaveBeenCalled();
  });

  it("uses the shared username normalization rules during registration", () => {
    stubWindow("?case=username");
    const tree = openRegistration();
    const usernameInput = findById(tree, "register-username");
    expect(usernameInput?.props.minLength).toBeUndefined();
    expect(usernameInput?.props.maxLength).toBeUndefined();
    changeInput(tree, "register-username", "has space");
    changeInput(tree, "register-email", "learner@example.com");
    changeInput(tree, "register-password", "abcdefgh");
    changeInput(tree, "register-password-confirm", "abcdefgh");

    const ready = renderPage();
    const form = findFormWithId(ready, "register-username");
    (form!.props.onSubmit as (event: { preventDefault: () => void }) => void)({
      preventDefault: vi.fn(),
    });

    expect(authToastMessage(renderPage())).toContain("登录账号");
    expect(harness.request).not.toHaveBeenCalled();
  });
});
