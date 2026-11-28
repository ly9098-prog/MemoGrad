import { ApiError } from "@/lib/api/errors";

export type AccountOperationFeedback = {
  busy: boolean;
  setBusy: (value: boolean) => void;
  setError: (value: string) => void;
  setMessage: (value: string) => void;
  resetFeedback: () => void;
};

export function accountSettingsError(error: unknown) {
  if (error instanceof ApiError) return error.message;
  if (error instanceof TypeError) return "网络连接失败，请稍后重试";
  return "操作未完成，请稍后重试";
}
