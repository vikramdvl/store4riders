let pendingNavigationPath: string | null = null;

function normalizeHrefToPathname(href: string): string | null {
  const trimmed = href.trim();
  if (!trimmed || !trimmed.startsWith("/")) return null;
  const withoutHash = trimmed.split("#")[0] || "";
  const withoutQuery = withoutHash.split("?")[0] || "";
  return withoutQuery || "/";
}

export function setPendingNavigationPath(href: string | null): void {
  pendingNavigationPath = href ? normalizeHrefToPathname(href) : null;
}

export function getPendingNavigationPath(): string | null {
  return pendingNavigationPath;
}
