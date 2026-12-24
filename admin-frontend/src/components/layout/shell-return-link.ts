const ROUTE_LABELS: Record<string, string> = {
  "/dashboard": "首页",
  "/mistakes": "错题本",
  "/practice": "练习",
  "/questions": "题库",
  "/formulas": "公式库",
  "/account": "学习首页",
  "/notifications": "通知",
};

export function resolveShellReturnLink(previousPath: string | null, currentPath: string) {
  if (!previousPath || previousPath === currentPath || previousPath.startsWith("/login") || currentPath.startsWith("/login") || currentPath === "/dashboard") return null;
  const routeLabel = ROUTE_LABELS[previousPath];
  return { href: previousPath, label: routeLabel ? "返回" + routeLabel : "返回上一页" };
}
