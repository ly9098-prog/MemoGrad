export const MIN_USER_PASSWORD_LENGTH = 8;
export const BCRYPT_MAX_PASSWORD_BYTES = 72;
export const MIN_USERNAME_LENGTH = 3;
export const MAX_USERNAME_LENGTH = 32;

export function unicodeLength(value: string) {
  return Array.from(value).length;
}

export function utf8ByteLength(value: string) {
  return new TextEncoder().encode(value).length;
}

export function normalizeUsernameDisplay(value: string) {
  return value.normalize("NFKC").trim();
}

export function passwordValidationError(value: string) {
  if (unicodeLength(value) < MIN_USER_PASSWORD_LENGTH) {
    return `密码至少需要 ${MIN_USER_PASSWORD_LENGTH} 个字符`;
  }
  if (utf8ByteLength(value) > BCRYPT_MAX_PASSWORD_BYTES) {
    return `密码不能超过 ${BCRYPT_MAX_PASSWORD_BYTES} 字节`;
  }
  return "";
}

export function usernameValidationError(value: string) {
  const display = normalizeUsernameDisplay(value);
  const length = unicodeLength(display);
  if (length < MIN_USERNAME_LENGTH || length > MAX_USERNAME_LENGTH) {
    return `登录账号需为 ${MIN_USERNAME_LENGTH}–${MAX_USERNAME_LENGTH} 个字符`;
  }
  if (!/^[\p{L}\p{N}_.-]+$/u.test(display)) {
    return "登录账号仅支持中文、英文字母、数字、点、下划线和短横线";
  }
  if (/^[._-]|[._-]$/.test(display)) {
    return "登录账号不能以点、下划线和短横线开头或结尾";
  }
  return "";
}

export function userPasswordRequirements(value: string) {
  return [
    {
      label: `至少 ${MIN_USER_PASSWORD_LENGTH} 个字符`,
      met: unicodeLength(value) >= MIN_USER_PASSWORD_LENGTH,
    },
    {
      label: `不超过 ${BCRYPT_MAX_PASSWORD_BYTES} 字节`,
      met: Boolean(value) && utf8ByteLength(value) <= BCRYPT_MAX_PASSWORD_BYTES,
    },
  ];
}
