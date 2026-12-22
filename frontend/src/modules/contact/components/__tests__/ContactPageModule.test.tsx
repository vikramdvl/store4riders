import React from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ContactPageModule } from "../ContactPageModule";

let mockFromParam: string | null = null;

vi.mock("next/navigation", () => ({
  usePathname: () => "/contact-store4riders",
  useSearchParams: () => ({
    get: (key: string) => (key === "from" ? mockFromParam : null),
  }),
}));

const mockSubmitMutateAsync = vi.fn();
const mockRefetchCaptcha = vi.fn();
const mockVerifyContactOrderNumber = vi.fn();

vi.mock("@/core/hooks/useContactIssues", () => ({
  verifyContactOrderNumber: (...args: any[]) => mockVerifyContactOrderNumber(...args),
  useContactCaptcha: () => ({
    data: {
      question: "8 + 5 = ?",
      captchaToken: "signed_captcha_token_123456",
    },
    isLoading: false,
    refetch: mockRefetchCaptcha,
  }),
  useSubmitContactIssue: () => ({
    mutateAsync: mockSubmitMutateAsync,
    isPending: false,
    isError: false,
    error: null,
  }),
}));

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({
    data: {
      supportPhone: "07795688316",
      supportEmail: "support@store4riders.com",
      whatsappNumber: "+91 - 7263007788",
    },
  }),
}));

vi.mock("@/modules/homepage/components/TopBanner", () => ({
  TopBanner: () => <div data-testid="top-banner">TopBanner</div>,
}));

vi.mock("@/modules/homepage/components/Navbar", () => ({
  Navbar: () => <div data-testid="navbar">Navbar</div>,
}));

vi.mock("@/modules/homepage/components/Footer", () => ({
  Footer: () => <div data-testid="footer">Footer</div>,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("ContactPageModule — Validation & Inquiry Submission", () => {
  beforeEach(() => {
    mockFromParam = null;
    vi.clearAllMocks();
    mockVerifyContactOrderNumber.mockResolvedValue(true);
  });

  it("renders breadcrumb navigation including My Account link when navigating from profile", () => {
    mockFromParam = "account";
    render(<ContactPageModule />);

    const breadcrumbNav = screen.getByRole("navigation", { name: /Breadcrumb/i });
    expect(within(breadcrumbNav).getByRole("link", { name: /Home/i })).toHaveAttribute("href", "/");
    expect(within(breadcrumbNav).getByRole("link", { name: "My Account" })).toHaveAttribute("href", "/account");
    expect(within(breadcrumbNav).getByText("Help & Support")).toBeInTheDocument();
  });

  it("renders all form fields, limits, and helper text", () => {
    render(<ContactPageModule />);

    expect(screen.getByLabelText(/Issue Category/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Full name")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Email address")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("10-digit WhatsApp no.")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Order number")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Brief subject")).toBeInTheDocument();
    expect(
      screen.getByText(/10-digit WhatsApp \/ mobile number for quick support updates/i)
    ).toBeInTheDocument();
  });

  it("blocks submission when required fields are empty or invalid", async () => {
    render(<ContactPageModule />);

    fireEvent.click(screen.getByRole("button", { name: /Submit Support Request/i }));

    expect(await screen.findByText(/Name must be at least 2 characters/i)).toBeInTheDocument();
    expect(await screen.findByText(/Please provide a valid email address/i)).toBeInTheDocument();
    expect(await screen.findByText(/Please enter a valid 10-digit Indian mobile number/i)).toBeInTheDocument();
    expect(await screen.findByText(/Subject must be at least 3 characters/i)).toBeInTheDocument();
    expect(
      await screen.findByText(/Please provide detailed description \(at least 10 characters\)/i)
    ).toBeInTheDocument();
    expect(mockSubmitMutateAsync).not.toHaveBeenCalled();
  });

  it("rejects invalid dummy phone numbers like 1111111111 or short digits", async () => {
    render(<ContactPageModule />);

    const phoneInput = screen.getByPlaceholderText("10-digit WhatsApp no.");
    fireEvent.change(phoneInput, { target: { value: "1111111111" } });
    fireEvent.blur(phoneInput);

    fireEvent.click(screen.getByRole("button", { name: /Submit Support Request/i }));

    expect(
      await screen.findByText(/Please enter a valid 10-digit Indian mobile number/i)
    ).toBeInTheDocument();
    expect(mockSubmitMutateAsync).not.toHaveBeenCalled();
  });

  it("submits valid contact inquiry and shows ticket success screen", async () => {
    mockSubmitMutateAsync.mockResolvedValue({
      data: {
        ticketId: "TKT-20261129-A1B2C3",
      },
    });

    render(<ContactPageModule />);

    fireEvent.change(screen.getByPlaceholderText("Full name"), {
      target: { value: "Aarav Sharma" },
    });
    fireEvent.change(screen.getByPlaceholderText("Email address"), {
      target: { value: "aarav@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("10-digit WhatsApp no."), {
      target: { value: "9876543210" },
    });
    fireEvent.change(screen.getByPlaceholderText("Order number"), {
      target: { value: "#ORD-5544" },
    });
    fireEvent.change(screen.getByPlaceholderText("Brief subject"), {
      target: { value: "Helmet Visor Sizing" },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/Write your message/i),
      {
        target: {
          value: "Need urgent delivery update on Axor Apex Hunter helmet ordered yesterday.",
        },
      }
    );
    fireEvent.change(screen.getByPlaceholderText("Answer"), {
      target: { value: "13" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Submit Support Request/i }));

    await waitFor(() => {
      expect(mockSubmitMutateAsync).toHaveBeenCalledWith({
        category: "other",
        name: "Aarav Sharma",
        email: "aarav@example.com",
        phone: "9876543210",
        orderNumber: "#ORD-5544",
        subject: "Helmet Visor Sizing",
        message: "Need urgent delivery update on Axor Apex Hunter helmet ordered yesterday.",
        captchaToken: "signed_captcha_token_123456",
        captchaAnswer: "13",
      });
    });

    expect(await screen.findByText(/Issue Logged Successfully!/i)).toBeInTheDocument();
    expect(screen.getByText("TKT-20261129-A1B2C3")).toBeInTheDocument();
  });

  it("blocks submission when order number does not exist in backend", async () => {
    mockVerifyContactOrderNumber.mockResolvedValue(false);

    render(<ContactPageModule />);

    fireEvent.change(screen.getByPlaceholderText("Full name"), {
      target: { value: "Biswajit Adak" },
    });
    fireEvent.change(screen.getByPlaceholderText("Email address"), {
      target: { value: "biswajit@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("10-digit WhatsApp no."), {
      target: { value: "7356387857" },
    });
    const orderInput = screen.getByPlaceholderText("Order number");
    fireEvent.change(orderInput, {
      target: { value: "OD-S4R-0000000000" },
    });
    fireEvent.blur(orderInput);

    expect(await screen.findByText(/Order number not found/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Brief subject"), {
      target: { value: "Order issue" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Write your message/i), {
      target: { value: "Checking status of my order placed earlier." },
    });
    fireEvent.change(screen.getByPlaceholderText("Answer"), {
      target: { value: "13" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Submit Support Request/i }));

    await waitFor(() => {
      expect(mockSubmitMutateAsync).not.toHaveBeenCalled();
    });
  });

  it("rejects order number matching the entered phone number", async () => {
    render(<ContactPageModule />);

    fireEvent.change(screen.getByPlaceholderText("10-digit WhatsApp no."), {
      target: { value: "7356387857" },
    });
    const orderInput = screen.getByPlaceholderText("Order number");
    fireEvent.change(orderInput, {
      target: { value: "7356387857" },
    });
    fireEvent.blur(orderInput);

    expect(
      await screen.findByText(/Order number cannot be the same as your phone number/i)
    ).toBeInTheDocument();
    expect(mockVerifyContactOrderNumber).not.toHaveBeenCalled();
  });
});
