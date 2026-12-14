import { afterEach, expect, rs, test } from "@rstest/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

import { AssistantAvatar, MessageBody } from "@/components/deermate/ui";

const loadRenderer = rs.hoisted(() => rs.fn());
rs.mock("@/core/streamdown/components", () => {
  loadRenderer();
  throw new Error("Simulated offline chunk");
});

afterEach(cleanup);

test("only replies load the renderer and a failed download leaves inert text", async () => {
  const view = render(<AssistantAvatar />);
  expect(loadRenderer).not.toHaveBeenCalled();
  view.rerender(
    <MessageBody value="<memory>**Hello**</memory> <script>alert(1)</script>" />,
  );
  const region = screen.getByRole("region", { name: "Assistant message" });
  expect(region.textContent).toContain("**Hello**");
  await waitFor(() => expect(loadRenderer).toHaveBeenCalledTimes(1));
  expect(region.textContent).toContain("**Hello**");
  expect(region.textContent).not.toContain("<memory>");
  expect(region.querySelector("script")).toBeNull();
});
