import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next/image", () => ({
  default: ({ fill: _fill, unoptimized: _unoptimized, ...props }: any) => (
    <img {...props} alt={props.alt || ""} />
  ),
}));

import { CartItemImage } from "../CartItemImage";

describe("CartItemImage — Fallback & Referrer Safety", () => {
  it("falls back to secondary product images and finally /no-image.svg on image error", () => {
    const item = {
      image: "https://cdn.example.com/broken-variant.jpg",
      product: {
        name: "Test Touring Jacket",
        selectedColor: "Blue",
        images: [
          { url: "https://cdn.example.com/broken-variant.jpg" },
          { url: "https://cdn.example.com/valid-parent.jpg" },
        ],
      },
    };

    render(<CartItemImage item={item} alt="Test Touring Jacket" sizes="96px" />);

    const img = screen.getByRole("img", { name: "Test Touring Jacket" }) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("https://cdn.example.com/broken-variant.jpg");
    expect(img.getAttribute("referrerpolicy") || img.getAttribute("referrerPolicy")).toBe("no-referrer");

    fireEvent.error(img);
    expect(img.getAttribute("src")).toBe("https://cdn.example.com/valid-parent.jpg");

    fireEvent.error(img);
    expect(img.getAttribute("src")).toBe("/no-image.svg");
  });
});
