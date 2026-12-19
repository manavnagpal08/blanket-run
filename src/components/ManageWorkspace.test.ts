import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ManageWorkspace } from "./ManageWorkspace";

it("gives the damaged-supplies form its own labelled point and item controls", () => {
  const html = renderToStaticMarkup(
    createElement(ManageWorkspace, {
      points: [
        {
          id: "point",
          name: "Community hall",
          areaLabel: "North",
          isSample: false,
          createdAt: "2026-01-01",
        },
      ],
      shelters: [],
      submitting: false,
      postJson: vi.fn(),
      onSuccess: vi.fn(),
    }),
  );
  const damageSection = html
    .split("Record damaged or unusable supplies")[1]
    .split("</details>")[0];
  expect(damageSection).toContain("Collection point<select");
  expect(damageSection).toContain("Item<select");
  expect(damageSection).toContain("Number of damaged items");
  expect(damageSection).toContain("What happened?");
  expect(html).toContain("Needed by<input");
});
