import { expect, test } from "@rstest/core";
import { NextRequest } from "next/server";

import {
  WORKSPACE_REQUEST_PATH_HEADER,
  buildWorkspaceRequestPath,
  resolveWorkspaceRedirectTarget,
} from "@/core/auth/workspace-request-path";
import { proxy } from "@/proxy";

test("preserves valid /workspace paths and queries for redirect target", () => {
  expect(buildWorkspaceRequestPath("/workspace", "")).toBe("/workspace");
  expect(
    buildWorkspaceRequestPath("/workspace/work", "?tab=done&task_id=42"),
  ).toBe("/workspace/work?tab=done&task_id=42");
  expect(
    resolveWorkspaceRedirectTarget("/workspace/chats/abc?from=notify"),
  ).toBe("/workspace/chats/abc?from=notify");
});

test("rejects open redirects and non-workspace targets", () => {
  expect(buildWorkspaceRequestPath("//evil.com", "")).toBeNull();
  expect(buildWorkspaceRequestPath("/login", "")).toBeNull();
  expect(resolveWorkspaceRedirectTarget(null)).toBe("/workspace");
  expect(resolveWorkspaceRedirectTarget("")).toBe("/workspace");
  expect(resolveWorkspaceRedirectTarget("//evil.com")).toBe("/workspace");
  expect(resolveWorkspaceRedirectTarget("https://evil.com")).toBe("/workspace");
  expect(resolveWorkspaceRedirectTarget("/workspace\\evil")).toBe("/workspace");
  expect(resolveWorkspaceRedirectTarget("/login")).toBe("/workspace");
  expect(resolveWorkspaceRedirectTarget("/api/v1/auth/logout")).toBe(
    "/workspace",
  );
  expect(
    resolveWorkspaceRedirectTarget("/workspace?next=https://evil.com"),
  ).toBe("/workspace");
});

test("proxy strips spoofed request path header and forwards real workspace URL", () => {
  const req = new NextRequest(
    "http://127.0.0.1:3000/workspace/work?tab=done&task_id=42",
    {
      headers: {
        [WORKSPACE_REQUEST_PATH_HEADER]: "//evil.com",
      },
    },
  );
  const res = proxy(req);
  expect(res.headers.get(`x-middleware-request-${WORKSPACE_REQUEST_PATH_HEADER}`)).toBe(
    "/workspace/work?tab=done&task_id=42",
  );
});
