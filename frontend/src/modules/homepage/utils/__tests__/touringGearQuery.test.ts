import { describe, expect, it } from "vitest";
import {
  buildTouringGearApiQueryString,
  parseTouringGearQuery,
} from "../touringGearQuery";

describe("touringGearQuery", () => {
  it("parses direct category links like /gadgets", () => {
    expect(parseTouringGearQuery("/gadgets")).toEqual({
      category: "gadgets",
      limit: 4,
    });
    expect(buildTouringGearApiQueryString({ category: "gadgets", limit: 4 })).toBe(
      "category=gadgets&limit=4"
    );
  });

  it("uses the leaf slug for nested category links", () => {
    expect(parseTouringGearQuery("/riding-gear/riding-jackets/")).toEqual({
      category: "riding-jackets",
      limit: 4,
    });
  });

  it("parses /products category and search query params", () => {
    expect(parseTouringGearQuery("/products?category=communicators")).toEqual({
      category: "communicators",
      limit: 4,
    });
    expect(parseTouringGearQuery("/products?q=touring")).toEqual({
      search: "touring",
      limit: 4,
    });
    expect(parseTouringGearQuery("/products?search=intercom", 8)).toEqual({
      search: "intercom",
      limit: 8,
    });
  });

  it("returns null for generic non-category or external routes", () => {
    expect(parseTouringGearQuery("/products")).toBeNull();
    expect(parseTouringGearQuery("/sale")).toBeNull();
    expect(parseTouringGearQuery("/about")).toBeNull();
    expect(parseTouringGearQuery("https://example.com/gadgets")).toBeNull();
  });

  it("falls back to default touring search when link is empty", () => {
    expect(parseTouringGearQuery("")).toEqual({
      search: "touring",
      limit: 4,
    });
  });
});
