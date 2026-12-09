import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminPolicyPagesSettings } from "../components/AdminPolicyPagesSettings";

let mockPageParam: string | null = null;

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (key: string) => (key === "page" ? mockPageParam : null),
  }),
}));

import { toast } from "sonner";
import { revalidateStorefrontPaths } from "@/core/utils/revalidateStorefront";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/core/utils/revalidateStorefront", () => ({
  revalidateStorefrontPaths: vi.fn(),
}));

const apiGetMock = vi.fn();
const apiPutMock = vi.fn();

vi.mock("@/core/api/client", () => ({
  apiClient: {
    get: (...args: any[]) => apiGetMock(...args),
    put: (...args: any[]) => apiPutMock(...args),
  },
}));

function renderWithQueryClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
}

describe("AdminPolicyPagesSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPageParam = null;
    apiGetMock.mockResolvedValue({ data: { data: { policyPages: [] } } });
    apiPutMock.mockResolvedValue({ data: { data: {} } });
  });

  it("renders without crashing when no page query param is provided", async () => {
    renderWithQueryClient(<AdminPolicyPagesSettings />);

    await waitFor(() => {
      expect(screen.getByText(/Policy & Page Content Editor/i)).toBeDefined();
    });

    expect(screen.getByText(/\/returns-replacements-store4riders/i, { selector: "code" })).toBeDefined();
  });

  it("resolves legacy alias ?page=about-us to about-us-store4riders", async () => {
    mockPageParam = "about-us";
    renderWithQueryClient(<AdminPolicyPagesSettings />);

    await waitFor(() => {
      expect(screen.getByText(/\/about-us-store4riders/i, { selector: "code" })).toBeDefined();
    });
  });

  it("resolves legacy alias ?page=contact-us to contact-store4riders", async () => {
    mockPageParam = "contact-us";
    renderWithQueryClient(<AdminPolicyPagesSettings />);

    await waitFor(() => {
      expect(screen.getByText(/\/contact-store4riders/i, { selector: "code" })).toBeDefined();
    });
  });

  it("falls back safely when ?page is an unknown slug", async () => {
    mockPageParam = "unknown-policy-slug";
    renderWithQueryClient(<AdminPolicyPagesSettings />);

    await waitFor(() => {
      expect(screen.getByText(/Policy & Page Content Editor/i)).toBeDefined();
    });

    expect(screen.getByText(/\/returns-replacements-store4riders/i, { selector: "code" })).toBeDefined();
  });

  it("switches active page cleanly when clicking another page tab", async () => {
    renderWithQueryClient(<AdminPolicyPagesSettings />);

    await waitFor(() => {
      expect(screen.getByText(/Policy & Page Content Editor/i)).toBeDefined();
    });

    const shippingTab = screen.getByRole("button", { name: /Shipping & Delivery/i });
    fireEvent.click(shippingTab);

    expect(screen.getByText(/\/shipping-policies-store4riders/i, { selector: "code" })).toBeDefined();

    const canonicalSlugInput = screen.getByLabelText("Canonical URL Path") as HTMLInputElement;
    expect(canonicalSlugInput.readOnly).toBe(true);
    expect(canonicalSlugInput.value).toBe("shipping-policies-store4riders");
  });

  it("mounts unified RichTextEditor tools and renders s4r-rich-content in Storefront Preview", async () => {
    renderWithQueryClient(<AdminPolicyPagesSettings />);

    await waitFor(() => {
      expect(screen.getByText(/Policy & Page Content Editor/i)).toBeDefined();
    });

    expect(screen.getByTitle("Embed YouTube Video")).toBeDefined();
    expect(screen.getByTitle(/Insert Pre-made Templates/i)).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /Storefront Preview/i }));
    expect(document.querySelector(".policy-prose.s4r-rich-content")).not.toBeNull();
  });

  it("edits policy page title, subtitle, and HTML content and saves via PUT /settings", async () => {
    renderWithQueryClient(<AdminPolicyPagesSettings />);

    await waitFor(() => {
      expect(screen.getByText(/Policy & Page Content Editor/i)).toBeDefined();
    });

    const titleInput = screen.getByPlaceholderText("Page Title") as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "Updated Returns Policy" } });

    const subtitleInput = screen.getByPlaceholderText(/Brief summary sentence/i) as HTMLTextAreaElement;
    fireEvent.change(subtitleInput, { target: { value: "Updated 14-day exchange rules" } });

    fireEvent.click(screen.getAllByRole("button", { name: /HTML Source/i })[0]);
    const htmlTextarea = document.querySelector("textarea.font-mono") as HTMLTextAreaElement;
    expect(htmlTextarea).not.toBeNull();
    fireEvent.change(htmlTextarea, { target: { value: "<p>New HTML Policy Body</p>" } });

    fireEvent.click(screen.getByRole("button", { name: /Save All Pages/i }));

    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });

    const [endpoint, body] = apiPutMock.mock.calls[0];
    expect(endpoint).toBe("/settings");
    const savedReturns = body.policyPages.find(
      (p: any) => p.slug === "returns-replacements-store4riders"
    );
    expect(savedReturns).toBeDefined();
    expect(savedReturns.title).toBe("Updated Returns Policy");
    expect(savedReturns.subtitle).toBe("Updated 14-day exchange rules");
    expect(savedReturns.contentHtml).toBe("<p>New HTML Policy Body</p>");
    expect(revalidateStorefrontPaths).toHaveBeenCalledWith(
      expect.arrayContaining([
        "/returns-replacements-store4riders",
        "/returns",
        "/about-us-store4riders",
      ])
    );
    expect(toast.success).toHaveBeenCalled();
  });

  it("preserves saved policy edits and cleared fields on reload without reverting to defaults", async () => {
    apiGetMock.mockResolvedValueOnce({
      data: {
        data: {
          policyPages: [
            {
              slug: "returns-replacements-store4riders",
              title: "Saved Custom Returns",
              subtitle: "",
              badge: "Custom Badge",
              lastUpdated: "December 2026",
              summaryAlertTitle: "",
              summaryAlertText: "",
              summaryAlertType: "info",
              contentHtml: "<p>Persisted custom content</p>",
              isActive: true,
            },
          ],
        },
      },
    });

    renderWithQueryClient(<AdminPolicyPagesSettings />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("Saved Custom Returns")).toBeDefined();
    });

    expect(screen.getByDisplayValue("Custom Badge")).toBeDefined();
    expect(screen.getByDisplayValue("December 2026")).toBeDefined();
    const subtitleInput = screen.getByPlaceholderText(/Brief summary sentence/i) as HTMLTextAreaElement;
    expect(subtitleInput.value).toBe("");
  });

  it("shows error toast when saving policy pages fails", async () => {
    apiPutMock.mockRejectedValueOnce({
      response: { data: { error: "Database write failed" } },
    });

    renderWithQueryClient(<AdminPolicyPagesSettings />);
    await waitFor(() => {
      expect(screen.getByText(/Policy & Page Content Editor/i)).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: /Save All Pages/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Database write failed");
    });
  });
});
