// Shared by navigation and login redirects. Keep editor routes out of this list.
export function isLearnerPath(pathname: string): boolean {
  if (["/dashboard", "/practice", "/mistakes", "/mistakes/review", "/formulas"].includes(pathname))
    return true;
  return ["/practice/knowledge", "/questions", "/knowledge-graph", "/account", "/notifications"].some(
    (root) => pathname === root || pathname.startsWith(`${root}/`),
  );
}
