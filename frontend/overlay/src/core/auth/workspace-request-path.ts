import { DEFAULT_AUTH_NEXT_PATH, validateAuthNextPath } from "./next-path";

export const WORKSPACE_REQUEST_PATH_HEADER = "x-deermate-request-path";

export function isWorkspaceNextPath(path: string): boolean {
  return (
    path === "/workspace" ||
    path.startsWith("/workspace/") ||
    path.startsWith("/workspace?")
  );
}

export function buildWorkspaceRequestPath(
  pathname: string,
  search: string,
): string | null {
  const valid = validateAuthNextPath(`${pathname}${search}`);
  return valid && isWorkspaceNextPath(valid) ? valid : null;
}

export function resolveWorkspaceRedirectTarget(
  headerValue: string | null | undefined,
): string {
  const valid = validateAuthNextPath(headerValue);
  return valid && isWorkspaceNextPath(valid) ? valid : DEFAULT_AUTH_NEXT_PATH;
}
