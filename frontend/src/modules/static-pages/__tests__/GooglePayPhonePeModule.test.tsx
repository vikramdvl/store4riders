import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GooglePayPhonePeModule } from "../components/GooglePayPhonePeModule";

vi.mock("next/navigation", () => ({
  usePathname: () => "/googlepay-phonepay",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({
    push: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({
    data: {
      supportPhone: "+91 - 7263007788",
      supportEmail: "contact@store4riders.com",
      whatsappNumber: "7263007788",
      policyPages: [],
    },
    isLoading: false,
  }),
}));

function renderWithClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
}

describe("GooglePayPhonePeModule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders within the Store Policies layout with directory sidebar and panel content", () => {
    renderWithClient(<GooglePayPhonePeModule />);

    // Directory sidebar title
    expect(
      screen.getByRole("heading", { level: 3, name: /Store Policies/i })
    ).toBeInTheDocument();
    expect(screen.getByText("Orders & Exchanges")).toBeInTheDocument();

    // Verify sidebar item links exist and have active styling classes
    const gpayLinks = screen.getAllByRole("link", { name: /Store4Riders Gpay\/PhonePay/i });
    expect(gpayLinks.length).toBeGreaterThanOrEqual(2);
    // Desktop sidebar link has border-brand and text-brand
    const desktopSidebarLink = gpayLinks.find((el) => el.className.includes("border-brand"));
    expect(desktopSidebarLink).toBeDefined();
    expect(desktopSidebarLink?.className).toContain("bg-brand/10");
    expect(desktopSidebarLink?.className).toContain("text-brand");

    // Main policy panel title
    expect(
      screen.getByRole("heading", { level: 1, name: "Store4Riders Gpay/PhonePay" })
    ).toBeInTheDocument();

    // Payment details inside panel
    expect(screen.getByText("9834999284")).toBeInTheDocument();
    expect(screen.getByText("9834999284@okbizaxis")).toBeInTheDocument();
    expect(screen.getAllByText("Motohive Media Pvt. Ltd.").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("916020025974548")).toBeInTheDocument();
    expect(screen.getByText("UTIB0002840")).toBeInTheDocument();
  });

  it("copies UPI ID and shows toast on click", async () => {
    const clipboardSpy = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: {
        writeText: clipboardSpy,
      },
    });

    const { toast } = await import("sonner");

    renderWithClient(<GooglePayPhonePeModule />);

    const copyUpiBtn = screen.getByRole("button", { name: /Copy UPI ID/i });
    fireEvent.click(copyUpiBtn);

    expect(clipboardSpy).toHaveBeenCalledWith("9834999284@okbizaxis");
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("UPI ID copied to clipboard");
    });
  });

  it("renders QR code download link and brand logos", () => {
    renderWithClient(<GooglePayPhonePeModule />);

    const downloadLink = screen.getByRole("link", { name: /Download Standee QR Code/i });
    expect(downloadLink).toBeInTheDocument();
    expect(downloadLink).toHaveAttribute(
      "href",
      "/images/payment/Store4Riders-UPI-details.webp"
    );

    expect(screen.getByAltText("Google Pay")).toBeInTheDocument();
    expect(screen.getByAltText("PhonePe")).toBeInTheDocument();
  });
});
