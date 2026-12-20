import { describe, expect, it } from "vitest";

import { findByRoute, routeMatches } from "./match";

describe("routeMatches", () => {
  it("matches a literal route and ignores the query string", () => {
    expect(routeMatches("/servicing/board", "/servicing/board")).toBe(true);
    expect(routeMatches("/servicing/board", "/servicing/board?view=list")).toBe(true);
    expect(routeMatches("/servicing/board", "/servicing/parts")).toBe(false);
  });

  it("lets [x] stand for one segment only", () => {
    expect(routeMatches("/register/elevators/[id]", "/register/elevators/abc")).toBe(true);
    expect(routeMatches("/register/elevators/[id]", "/register/elevators")).toBe(false);
    expect(routeMatches("/register/elevators/[id]", "/register/elevators/a/b")).toBe(false);
  });

  it("treats the home route as the empty path", () => {
    expect(routeMatches("/", "/")).toBe(true);
    expect(routeMatches("/", "/tasks")).toBe(false);
  });
});

describe("findByRoute", () => {
  const items = [
    { id: "project", routes: ["/projects/[id]"] },
    { id: "project-tasks", routes: ["/projects/tasks"] },
  ];

  it("prefers a literal route over a dynamic one", () => {
    expect(findByRoute(items, "/projects/tasks")?.id).toBe("project-tasks");
    expect(findByRoute(items, "/projects/p-1")?.id).toBe("project");
  });

  it("returns null when nothing matches", () => {
    expect(findByRoute(items, "/billing")).toBeNull();
  });
});
