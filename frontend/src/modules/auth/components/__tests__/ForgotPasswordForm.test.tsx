import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { toast } from "sonner";
import ForgotPasswordForm from "../ForgotPasswordForm";

const mockForgotMutate = vi.fn();
const mockResetWithOtpMutate = vi.fn();

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (key: string) => (key === "email" ? "rider@example.com" : null),
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/core/hooks/useAuth", () => ({
  useForgotPassword: () => ({
    mutate: mockForgotMutate,
    isPending: false,
  }),
  useResetPasswordWithOtp: () => ({
    mutate: mockResetWithOtpMutate,
    isPending: false,
  }),
  useAdminResetPasswordWithOtp: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
}));

describe("ForgotPasswordForm — Cooldown & Spam Protection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("submits email and transitions to OTP confirmation screen with 60s cooldown timer", async () => {
    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onSuccess?.();
    });

    render(<ForgotPasswordForm />);

    const submitBtn = screen.getByRole("button", { name: /Send OTP/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockForgotMutate).toHaveBeenCalledWith(
        { email: "rider@example.com" },
        expect.any(Object)
      );
    });

    // Confirmation screen rendered
    expect(await screen.findByText(/Check your email for OTP/i)).toBeInTheDocument();
    expect(screen.getByText("rider@example.com")).toBeInTheDocument();

    // Resend button is initially disabled with countdown
    const resendBtn = screen.getByRole("button", { name: /Resend in 1 minute/i });
    expect(resendBtn).toBeDisabled();

    // Clicking while in cooldown should not call mutate again
    fireEvent.click(resendBtn);
    expect(mockForgotMutate).toHaveBeenCalledTimes(1);
  });

  it("decrements countdown timer and enables resend button when cooldown reaches 0s", async () => {
    vi.useFakeTimers();

    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onSuccess?.();
    });

    render(<ForgotPasswordForm />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));
    });

    expect(screen.getByRole("button", { name: /Resend in 1 minute/i })).toBeInTheDocument();

    // Advance by 10s
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });

    expect(screen.getByRole("button", { name: /Resend in 50 seconds/i })).toBeDisabled();

    // Advance remaining 50s
    await act(async () => {
      vi.advanceTimersByTime(50000);
    });

    const activeResendBtn = screen.getByRole("button", { name: /Resend OTP/i });
    expect(activeResendBtn).not.toBeDisabled();

    // Click active resend
    await act(async () => {
      fireEvent.click(activeResendBtn);
    });
    expect(mockForgotMutate).toHaveBeenCalledTimes(2);
  });

  it("displays live Retry-After countdown in RateLimitNotice and disables submit on 429 error", async () => {
    vi.useFakeTimers();

    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onError?.({
        response: {
          status: 429,
          data: { error: "Too many password reset requests.", retryAfterSeconds: 45 },
        },
      });
    });

    render(<ForgotPasswordForm />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));
    });

    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("Too many password reset requests. Please try again in 45 seconds.");
    expect(notice).toHaveTextContent("Try again in 45 seconds.");

    const submitBtn = screen.getByRole("button", { name: /Please wait \(45 seconds\)/i });
    expect(submitBtn).toBeDisabled();

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.getByRole("button", { name: /Please wait \(40 seconds\)/i })).toBeDisabled();
  });

  it("submits OTP verification immediately on first click even while 60s resend cooldown is active", async () => {
    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onSuccess?.();
    });

    render(<ForgotPasswordForm />);

    fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));
    expect(await screen.findByText(/Check your email for OTP/i)).toBeInTheDocument();

    // Resend cooldown is active (1 minute)
    expect(screen.getByRole("button", { name: /Resend in 1 minute/i })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/6-Digit OTP/i), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText(/^New Password$/i), { target: { value: "Rider@1234" } });
    fireEvent.change(screen.getByLabelText(/Confirm New Password/i), { target: { value: "Rider@1234" } });

    fireEvent.click(screen.getByRole("button", { name: /Verify OTP & Reset Password/i }));

    await waitFor(() => {
      expect(mockResetWithOtpMutate).toHaveBeenCalledTimes(1);
      expect(mockResetWithOtpMutate).toHaveBeenCalledWith(
        {
          email: "rider@example.com",
          otp: "123456",
          password: "Rider@1234",
        },
        expect.any(Object)
      );
    });
  });

  it("shows inline validation errors when OTP or passwords are invalid on submit", async () => {
    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onSuccess?.();
    });

    render(<ForgotPasswordForm />);

    fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));
    expect(await screen.findByText(/Check your email for OTP/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Verify OTP & Reset Password/i }));
    expect(await screen.findByText(/Please enter the 6-digit verification OTP\./i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/6-Digit OTP/i), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText(/^New Password$/i), { target: { value: "Rider@1234" } });
    fireEvent.change(screen.getByLabelText(/Confirm New Password/i), { target: { value: "Mismatch@1" } });

    fireEvent.click(screen.getByRole("button", { name: /Verify OTP & Reset Password/i }));
    expect(await screen.findByText(/Passwords do not match\./i)).toBeInTheDocument();
    expect(mockResetWithOtpMutate).not.toHaveBeenCalled();
  });

  it("blocks unregistered email (404 from forgot-password), shows inline error with register link, and does not open OTP box", async () => {
    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onError?.({
        response: {
          status: 404,
          data: { error: "Account with this email not found" },
          headers: {},
        },
      });
    });

    render(<ForgotPasswordForm />);

    const emailInput = screen.getByLabelText(/Email address/i);
    fireEvent.change(emailInput, { target: { value: "notregistered@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));

    expect(
      await screen.findByText(/No account found with this email address/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Create an account/i })).toHaveAttribute(
      "href",
      "/register"
    );
    expect(screen.queryByText(/Check your email for OTP/i)).not.toBeInTheDocument();
  });

  it("shows inline error for 400 domain/disposable email validation without showing register link or opening OTP box", async () => {
    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onError?.({
        response: {
          status: 400,
          data: { error: "Temporary or disposable email addresses are not allowed. Please use a valid email address." },
          headers: {},
        },
      });
    });

    render(<ForgotPasswordForm />);

    const emailInput = screen.getByLabelText(/Email address/i);
    fireEvent.change(emailInput, { target: { value: "fake@yopmail.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));

    expect(
      await screen.findByText(/Temporary or disposable email addresses are not allowed/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Create an account/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Check your email for OTP/i)).not.toBeInTheDocument();
  });

  it("shows inline validation error for invalid email format without calling API", async () => {
    render(<ForgotPasswordForm />);

    const emailInput = screen.getByLabelText(/Email address/i);
    fireEvent.change(emailInput, { target: { value: "invalid-email" } });
    fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));

    expect(
      await screen.findByText(/Please enter a valid email address/i)
    ).toBeInTheDocument();
    expect(mockForgotMutate).not.toHaveBeenCalled();
  });

  it("shows email and WhatsApp masked phone in heading, text, and toast when backend confirms WhatsApp OTP delivery", async () => {
    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onSuccess?.({
        data: {
          emailSent: true,
          whatsappSent: true,
          maskedPhone: "+91 ••••••4263",
          channels: ["email", "whatsapp"],
        },
      });
    });

    render(<ForgotPasswordForm />);

    fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));

    expect(
      await screen.findByText(/Check your email & WhatsApp for OTP/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/\+91 ••••••4263/)).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith(
      "Verification OTP sent to rider@example.com and WhatsApp (+91 ••••••4263)"
    );
  });

  it("persists OTP resend cooldown across page refresh (unmount + remount)", async () => {
    vi.useFakeTimers();
    mockForgotMutate.mockImplementation((_data, options) => {
      options?.onSuccess?.({ data: { emailSent: true, whatsappSent: false } });
    });

    const firstMount = render(<ForgotPasswordForm />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));
    });
    expect(screen.getByRole("button", { name: /Resend in 1 minute/i })).toBeDisabled();

    // Simulate 20 seconds passing, then full page refresh
    await act(async () => {
      vi.advanceTimersByTime(20000);
    });
    firstMount.unmount();

    render(<ForgotPasswordForm />);
    const submitBtn = screen.getByRole("button", { name: /Please wait \(40 seconds\)/i });
    expect(submitBtn).toBeDisabled();
  });
});
