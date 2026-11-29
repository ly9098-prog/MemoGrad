/** Match the shared credential policy, including bcrypt's UTF-8 byte limit. */
export function passwordValidationError(value: string, confirmation: string) {
  if (value.length < 12 || !/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/\d/.test(value)) {
    return "密码需至少 12 位，并同时包含大写字母、小写字母和数字";
  }
  if (new TextEncoder().encode(value).length > 72) return "密码不能超过 72 字节，请缩短后重试";
  if (value !== confirmation) return "两次输入的新密码不一致";
  return "";
}

export function usernameValidationError(value: string) {
  return /^[\p{Script=Han}A-Za-z0-9._-]{3,32}$/u.test(value)
    ? "" : "登录账号需为 3–32 位中文、英文字母、数字或 ._-";
}
