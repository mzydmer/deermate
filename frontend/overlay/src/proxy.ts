import { type NextRequest, NextResponse } from "next/server";

import {
  WORKSPACE_REQUEST_PATH_HEADER,
  buildWorkspaceRequestPath,
} from "@/core/auth/workspace-request-path";

export function proxy(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete(WORKSPACE_REQUEST_PATH_HEADER);
  const requestPath = buildWorkspaceRequestPath(
    request.nextUrl.pathname,
    request.nextUrl.search,
  );
  if (requestPath) {
    requestHeaders.set(WORKSPACE_REQUEST_PATH_HEADER, requestPath);
  }
  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: ["/workspace", "/workspace/:path*"],
};
