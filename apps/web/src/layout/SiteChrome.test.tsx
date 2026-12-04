import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SiteChrome } from "./SiteChrome";

const segment = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("next/navigation", () => ({ useSelectedLayoutSegment: () => segment.value }));

describe("SiteChrome", () => {
  it.each([null, "trails", "submit"])("shows the site around %s", (value) => {
    segment.value = value;
    render(<SiteChrome site={<p>site</p>} workspace={<p>workspace</p>} />);
    expect(screen.getByText("site")).toBeInTheDocument();
    expect(screen.queryByText("workspace")).toBeNull();
  });

  it("shows only the workspace on the GPX editor", () => {
    segment.value = "gpx-editor";
    render(<SiteChrome site={<p>site</p>} workspace={<p>workspace</p>} />);
    expect(screen.getByText("workspace")).toBeInTheDocument();
    expect(screen.queryByText("site")).toBeNull();
  });
});
