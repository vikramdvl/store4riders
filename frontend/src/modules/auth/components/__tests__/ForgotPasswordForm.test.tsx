import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import ForgotPasswordForm from "../ForgotPasswordForm";

const mockForgotMutate = vi.fn();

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
    mutate: vi.fn(),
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
});
