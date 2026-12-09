import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminFooterSettings } from "../components/AdminFooterSettings";

const toastSuccessMock = vi.fn();
const toastErrorMock = vi.fn();
const toastInfoMock = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    success: (...args: any[]) => toastSuccessMock(...args),
    error: (...args: any[]) => toastErrorMock(...args),
    info: (...args: any[]) => toastInfoMock(...args),
  },
}));

const revalidateMock = vi.fn();
vi.mock("@/core/utils/revalidateStorefront", () => ({
  revalidateStorefrontPaths: (...args: any[]) => revalidateMock(...args),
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
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
    ),
  };
}

const SAMPLE_FOOTER_CONFIG = {
  aboutText: "Premium riding gear store in India.",
  showContact: true,
  contactPhone: "+91 7263007788",
  contactEmail: "support@store4riders.com",
  contactAddress: "Pune, Maharashtra",
  showSocialLinks: true,
  column1Title: "EXCHANGE & REPLACEMENTS",
  column1Links: [
    { label: "Exchange & Replacements", url: "/returns-replacements-store4riders", openInNewTab: false },
    { label: "Warranty", url: "/warranty", openInNewTab: false },
  ],
  column2Title: "SUPPORT AND SERVICES",
  column2Links: [
    { label: "Your Account", url: "/account", openInNewTab: false },
    { label: "Rider Assist", url: "/rider-assist", openInNewTab: false },
  ],
  column3Title: "POLICIES & LEGAL",
  column3Links: [
    { label: "Conditions of Sale & Use", url: "/store4riders-conditions-of-use-and-sale", openInNewTab: false },
  ],
  column4Title: "ABOUT US",
  column4Links: [
    { label: "About us", url: "/about-us-store4riders", openInNewTab: false },
  ],
  newsletterTitle: "SUBSCRIBE US",
  newsletterSubtitle: "Get updates on new riding gear.",
  newsletterPlaceholder: "Enter your email",
  copyrightText: "© {year} Store4Riders. All rights reserved.",
  bottomLinks: [
    { label: "Privacy Policy", url: "/privacy-policy-cookie-restriction-mode", openInNewTab: false },
  ],
};

describe("AdminFooterSettings — End-to-End Save, Edit, Delete & Persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiGetMock.mockResolvedValue({
      data: { data: { footerConfig: structuredClone(SAMPLE_FOOTER_CONFIG) } },
    });
    apiPutMock.mockResolvedValue({ data: { success: true, data: {} } });
  });

  it("loads existing footerConfig from GET /admin/settings and renders all sections", async () => {
    renderWithQueryClient(<AdminFooterSettings />);

    await waitFor(() => {
      expect(screen.getByText(/Footer Navigation & Content Settings/i)).toBeInTheDocument();
    });

    expect(apiGetMock).toHaveBeenCalledWith("/admin/settings");
    expect(screen.getByDisplayValue("Premium riding gear store in India.")).toBeInTheDocument();
    expect(screen.getByDisplayValue("+91 7263007788")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Exchange & Replacements")).toBeInTheDocument();
    expect(screen.getAllByDisplayValue("Warranty").length).toBeGreaterThanOrEqual(1);
  });

  it("edits text fields and saves exact footerConfig via PUT /admin/settings with cache invalidation & revalidation", async () => {
    const { queryClient } = renderWithQueryClient(<AdminFooterSettings />);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    await waitFor(() => {
      expect(screen.getByDisplayValue("Premium riding gear store in India.")).toBeInTheDocument();
    });

    const aboutInput = screen.getByDisplayValue("Premium riding gear store in India.");
    fireEvent.change(aboutInput, { target: { value: "Updated Store4Riders tagline." } });

    const phoneInput = screen.getByDisplayValue("+91 7263007788");
    fireEvent.change(phoneInput, { target: { value: "+91 9999988888" } });

    const copyrightInput = screen.getByDisplayValue("© {year} Store4Riders. All rights reserved.");
    fireEvent.change(copyrightInput, { target: { value: "© {year} MotoHive Updated." } });

    const saveButtons = screen.getAllByRole("button", { name: /^Save Footer$/i });
    fireEvent.click(saveButtons[0]);

    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });

    const [endpoint, payload] = apiPutMock.mock.calls[0];
    expect(endpoint).toBe("/admin/settings");
    expect(payload.footerConfig.aboutText).toBe("Updated Store4Riders tagline.");
    expect(payload.footerConfig.contactPhone).toBe("+91 9999988888");
    expect(payload.footerConfig.copyrightText).toBe("© {year} MotoHive Updated.");

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["publicSettings"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin-settings"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["settings"] });
    expect(revalidateMock).toHaveBeenCalledWith(
      expect.arrayContaining(["/", "/products", "/about-us-store4riders", "/contact-store4riders"])
    );
    expect(toastSuccessMock).toHaveBeenCalled();
  });

  it("adds a new link, edits its label/url, and persists it on save", async () => {
    renderWithQueryClient(<AdminFooterSettings />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("Exchange & Replacements")).toBeInTheDocument();
    });

    const addButtons = screen.getAllByRole("button", { name: /Add Link/i });
    fireEvent.click(addButtons[0]);

    const newLabelInput = screen.getByDisplayValue("New Link");
    fireEvent.change(newLabelInput, { target: { value: "Size Guide" } });

    const saveButtons = screen.getAllByRole("button", { name: /^Save Footer$/i });
    fireEvent.click(saveButtons[0]);

    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });

    const sentLinks = apiPutMock.mock.calls[0][1].footerConfig.column1Links;
    expect(sentLinks).toHaveLength(3);
    expect(sentLinks[2]).toEqual({
      label: "Size Guide",
      url: "/",
      openInNewTab: false,
    });
  });

  it("deletes a link and persists the reduced list (including deleting all links in a column)", async () => {
    renderWithQueryClient(<AdminFooterSettings />);

    await waitFor(() => {
      expect(screen.getAllByDisplayValue("Conditions of Sale & Use").length).toBeGreaterThanOrEqual(1);
    });

    const linkInput = screen
      .getAllByDisplayValue("Conditions of Sale & Use")
      .find((el) => el.tagName === "INPUT") as HTMLInputElement;
    const row = linkInput.closest("div.p-3") as HTMLElement;
    expect(row).not.toBeNull();

    const removeBtn = within(row).getByTitle("Remove Link");
    fireEvent.click(removeBtn);

    expect(
      screen.queryAllByDisplayValue("Conditions of Sale & Use").some((el) => el.tagName === "INPUT")
    ).toBe(false);

    const saveButtons = screen.getAllByRole("button", { name: /^Save Footer$/i });
    fireEvent.click(saveButtons[0]);

    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });

    const sentCol3 = apiPutMock.mock.calls[0][1].footerConfig.column3Links;
    expect(sentCol3).toEqual([]);
  });

  it("reorders links up/down and persists the new order", async () => {
    renderWithQueryClient(<AdminFooterSettings />);

    await waitFor(() => {
      expect(screen.getAllByDisplayValue("Warranty").length).toBeGreaterThanOrEqual(1);
    });

    const warrantyInput = screen
      .getAllByDisplayValue("Warranty")
      .find((el) => el.tagName === "INPUT") as HTMLInputElement;
    const row = warrantyInput.closest("div.p-3") as HTMLElement;
    const moveUpBtn = within(row).getByTitle("Move Up");
    fireEvent.click(moveUpBtn);

    const saveButtons = screen.getAllByRole("button", { name: /^Save Footer$/i });
    fireEvent.click(saveButtons[0]);

    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });

    const sentCol1 = apiPutMock.mock.calls[0][1].footerConfig.column1Links;
    expect(sentCol1[0].label).toBe("Warranty");
    expect(sentCol1[1].label).toBe("Exchange & Replacements");
  });

  it("preserves saved edits and deletions across unmount/remount reload", async () => {
    let savedConfig = structuredClone(SAMPLE_FOOTER_CONFIG);
    apiGetMock.mockImplementation(async () => ({
      data: { data: { footerConfig: structuredClone(savedConfig) } },
    }));
    apiPutMock.mockImplementation(async (_url: string, body: any) => {
      savedConfig = structuredClone(body.footerConfig);
      return { data: { success: true, data: { footerConfig: savedConfig } } };
    });

    const { unmount } = renderWithQueryClient(<AdminFooterSettings />);

    await waitFor(() => {
      expect(screen.getAllByDisplayValue("Warranty").length).toBeGreaterThanOrEqual(1);
    });

    const warrantyInput = screen
      .getAllByDisplayValue("Warranty")
      .find((el) => el.tagName === "INPUT") as HTMLInputElement;
    const warrantyRow = warrantyInput.closest("div.p-3") as HTMLElement;
    fireEvent.click(within(warrantyRow).getByTitle("Remove Link"));

    fireEvent.change(screen.getByDisplayValue("Premium riding gear store in India."), {
      target: { value: "Persisted Tagline" },
    });

    fireEvent.click(screen.getAllByRole("button", { name: /^Save Footer$/i })[0]);
    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });

    unmount();

    renderWithQueryClient(<AdminFooterSettings />);
    await waitFor(() => {
      expect(screen.getByDisplayValue("Persisted Tagline")).toBeInTheDocument();
    });
    expect(
      screen.queryAllByDisplayValue("Warranty").some((el) => el.tagName === "INPUT")
    ).toBe(false);
  });

  it("shows error toast when save fails and does not report success", async () => {
    apiPutMock.mockRejectedValueOnce({
      response: { data: { error: "Validation failed: Label is required" } },
    });

    renderWithQueryClient(<AdminFooterSettings />);
    await waitFor(() => {
      expect(screen.getAllByDisplayValue("Warranty").length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getAllByRole("button", { name: /^Save Footer$/i })[0]);

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith("Validation failed: Label is required");
    });
    expect(toastSuccessMock).not.toHaveBeenCalled();
  });
});
