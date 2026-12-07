import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { RichTextEditor } from "../RichTextEditor";

describe("RichTextEditor inline image support", () => {
  it("resolves legacy Magento media directives on initial load so images render inside editor", () => {
    const onChange = vi.fn();
    const { container } = render(
      <RichTextEditor
        value='<p>Check this helmet</p><img src="{{media url="magefan_blog/1 liners.jpg"}}" alt="Liner" />'
        onChange={onChange}
      />
    );

    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/magefan_blog/1%20liners.webp"
    );
  });

  it("inserts uploaded or pasted image URLs cleanly even after modal input steals focus", () => {
    const onChange = vi.fn();
    render(<RichTextEditor value="<p>Article intro</p>" onChange={onChange} />);

    // Open insert image modal
    fireEvent.click(screen.getByTitle("Insert Image (Upload or URL)"));

    // Type an image URL in the modal input (modal steals focus from contentEditable)
    const urlInput = screen.getByPlaceholderText("https://...");
    fireEvent.change(urlInput, {
      target: { value: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/test-blog-img.webp" },
    });

    const altInput = screen.getByPlaceholderText("e.g. Aerodynamic spoiler ventilation");
    fireEvent.change(altInput, { target: { value: "Test Helmet Photo" } });

    fireEvent.click(screen.getByRole("button", { name: "Insert Image" }));

    expect(onChange).toHaveBeenCalled();
    const lastHtml = onChange.mock.calls[onChange.mock.calls.length - 1][0] as string;
    expect(lastHtml).toContain("https://d2zuvpvc0pfkya.cloudfront.net/uploads/test-blog-img.webp");
    expect(lastHtml).toContain('alt="Test Helmet Photo"');
  });

  it("inserts 2-column Image + Explanation template cleanly and preserves image-row layout tables on paste", () => {
    const onChange = vi.fn();
    const { container } = render(<RichTextEditor value="<p>Intro</p>" onChange={onChange} />);

    // 1. Insert via + Templates -> Image + Explanation (2-Col)
    fireEvent.click(screen.getByTitle(/Insert Pre-made Templates/i));
    fireEvent.click(screen.getByText("Image + Explanation (2-Col)"));

    let lastHtml = onChange.mock.calls[onChange.mock.calls.length - 1][0] as string;
    expect(lastHtml).toContain("s4r-media-table");
    expect(lastHtml).toContain("Feature Highlight Title");

    // 2. Paste an external 2-column Image + Explanation table (without <th>) and verify it does NOT become <thead><th>
    const editable = container.querySelector('[contenteditable="true"]')!;
    fireEvent.paste(editable, {
      clipboardData: {
        getData: (type: string) =>
          type === "text/html"
            ? '<table><tr><td><img src="https://example.com/vent.jpg" alt="Vent" /></td><td><h3>3D Air Vents</h3><p>Max airflow</p></td></tr></table>'
            : "",
      },
    });

    lastHtml = onChange.mock.calls[onChange.mock.calls.length - 1][0] as string;
    expect(lastHtml).toContain("s4r-media-table");
    expect(lastHtml).not.toContain("<thead");
    expect(lastHtml).toContain("https://example.com/vent.jpg");
  });

  it("embeds YouTube Shorts/watch URLs via Video modal and preserves YouTube embeds while stripping untrusted iframes on paste", () => {
    const onChange = vi.fn();
    const { container } = render(<RichTextEditor value="<p>Intro</p>" onChange={onChange} />);

    // 1. Embed via toolbar Video button (including Shorts URL)
    fireEvent.click(screen.getByTitle("Embed YouTube Video"));
    fireEvent.change(screen.getByPlaceholderText("e.g. https://www.youtube.com/watch?v=dQw4w9WgXcQ"), {
      target: { value: "https://youtube.com/shorts/dQw4w9WgXcQ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Embed Video" }));

    let lastHtml = onChange.mock.calls[onChange.mock.calls.length - 1][0] as string;
    expect(lastHtml).toContain("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");

    // 2. Pasted HTML preserves YouTube iframe cleanly while stripping evil iframe
    const editable = container.querySelector('[contenteditable="true"]')!;
    fireEvent.paste(editable, {
      clipboardData: {
        getData: (type: string) =>
          type === "text/html"
            ? '<p>Review</p><iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe><iframe src="https://evil.example/x"></iframe>'
            : "",
      },
    });

    lastHtml = onChange.mock.calls[onChange.mock.calls.length - 1][0] as string;
    expect(lastHtml).toContain("https://www.youtube-nocookie.com/embed/abcdefghijk");
    expect(lastHtml).not.toContain("evil.example");
  });

  it("renders s4r-rich-content canvas and auto-embeds plain-text YouTube iframe snippets and standalone URLs on paste", () => {
    const onChange = vi.fn();
    const { container } = render(<RichTextEditor value="" onChange={onChange} />);

    const editable = container.querySelector('[contenteditable="true"]');
    expect(editable?.className).toContain("s4r-rich-content");

    // 1. Plain-text paste of raw YouTube <iframe> embed code (e.g. YouTube "Copy embed code")
    fireEvent.paste(editable!, {
      clipboardData: {
        getData: (type: string) =>
          type === "text/plain"
            ? '<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>'
            : "",
      },
    });

    let lastHtml = onChange.mock.calls[onChange.mock.calls.length - 1][0] as string;
    expect(lastHtml).toContain("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(lastHtml).toContain("<iframe");

    // 2. Plain-text paste of standalone YouTube Live URL on empty block
    fireEvent.paste(editable!, {
      clipboardData: {
        getData: (type: string) =>
          type === "text/plain" ? "https://www.youtube.com/live/Live1234567" : "",
      },
    });

    lastHtml = onChange.mock.calls[onChange.mock.calls.length - 1][0] as string;
    expect(lastHtml).toContain("https://www.youtube-nocookie.com/embed/Live1234567");
  });

  it("preserves colspan attributes and multi-paragraph structure inside pasted table cells without breaking <p> nesting", () => {
    const onChange = vi.fn();
    const { container } = render(<RichTextEditor value="" onChange={onChange} />);
    const editable = container.querySelector('[contenteditable="true"]')!;

    fireEvent.paste(editable, {
      clipboardData: {
        getData: (type: string) =>
          type === "text/html"
            ? '<table><thead><tr><th colspan="2">Specs</th></tr></thead><tbody><tr><td colspan="2"><p>Para 1</p><p>Para 2</p></td></tr></tbody></table>'
            : "",
      },
    });

    const lastHtml = onChange.mock.calls[onChange.mock.calls.length - 1][0] as string;
    expect(lastHtml).toContain('colspan="2"');
    expect(lastHtml).toContain("<p>Para 1</p><p>Para 2</p>");
  });
});
