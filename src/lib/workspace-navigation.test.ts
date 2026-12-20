import { expect, it } from "vitest";
import { isWorkspaceSection, sectionFromPath, workspacePath } from "./workspace-navigation";

it("maps workspace pages to shareable paths and safely handles unknown paths", () => {
  expect(workspacePath("coverage")).toBe("/workspace/coverage");
  expect(workspacePath("coverage", "sample")).toBe("/demo");
  expect(workspacePath("runs", "sample")).toBe("/demo/runs");
  expect(sectionFromPath("/demo/runs")).toBe("runs");
  expect(workspacePath("runs")).toBe("/workspace/runs");
  expect(sectionFromPath("/workspace/runs")).toBe("runs");
  expect(sectionFromPath("/workspace/points/")).toBe("points");
  expect(sectionFromPath("/workspace/unknown")).toBe("coverage");
  expect(isWorkspaceSection("toString")).toBe(false);
});
