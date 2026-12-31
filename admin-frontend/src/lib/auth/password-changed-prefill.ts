export const PASSWORD_CHANGED_LOGIN_STORAGE_KEY = "user_password_changed_login";

const MAX_STORED_ACCOUNT_LENGTH = 254;

function cleanAccount(value: unknown) {
  if (typeof value !== "string") return null;
  const account = value.trim();
  if (!account || account.length > MAX_STORED_ACCOUNT_LENGTH) return null;
  if (/[\u0000-\u001f\u007f]/.test(account)) return null;
  return account;
}

export function storePasswordChangedLoginAccount(account: string) {
  const cleaned = cleanAccount(account);
  if (!cleaned) return;
  try {
    globalThis.sessionStorage.setItem(PASSWORD_CHANGED_LOGIN_STORAGE_KEY, cleaned);
  } catch {
    return;
  }
}

export function consumePasswordChangedLoginAccount() {
  try {
    const storage = globalThis.sessionStorage;
    const value = storage.getItem(PASSWORD_CHANGED_LOGIN_STORAGE_KEY);
    storage.removeItem(PASSWORD_CHANGED_LOGIN_STORAGE_KEY);
    return cleanAccount(value);
  } catch {
    return null;
  }
}
