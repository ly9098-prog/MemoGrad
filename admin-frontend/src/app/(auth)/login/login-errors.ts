import { ApiError } from "@/lib/api/errors";

export type LoginMode = "password" | "email";

export function loginErrorMessage(
  error: unknown,
  mode: LoginMode = "password",
) {
  if (error instanceof TypeError) return "网络异常，请检查连接后重试";
  if (!(error instanceof ApiError)) return "登录失败，请稍后重试";
  if (error.status === 401) {
    return mode === "email" ? "验证码无效或已过期" : "用户名或密码错误";
  }
  if (error.status === 403) return "当前账号无权访问管理后台";
  if (error.status === 409) return error.message || "账号状态已变化，请刷新后重试";
  if (error.status === 422) return error.message || "请检查填写内容";
  if (error.status === 429) return "尝试次数过多，请稍后再试";
  if (error.status >= 500) return "服务暂时不可用，请稍后再试";
  return error.message || "登录失败，请稍后重试";
}
