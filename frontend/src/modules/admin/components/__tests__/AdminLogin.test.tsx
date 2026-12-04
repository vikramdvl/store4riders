import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const replaceMock = vi.fn();
const mutateMock = vi.fn();
const useLoginMock = vi.fn();

vi.mock("next/image", () => ({
  default: ({ src, alt, fill: _fill, priority: _priority, ...props }: any) => (
    <img src={src} alt={alt} {...props} />
  ),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock("@/core/hooks/useAuth", () => ({
  useLogin: (...args: any[]) => useLoginMock(...args),
}));

vi.mock("@/stores/useAuthStore", () => {
  const storeState = {
    isAuthenticated: false,
    user: null,
    logout: vi.fn(),
  };
  const hook = () => storeState;
  hook.getState = () => storeState;
  return { useAuthStore: hook };
});

import { AdminLogin } from "../AdminLogin";

describe("AdminLogin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useLoginMock.mockReturnValue({
      mutate: mutateMock,
      isPending: false,
    });
  });

  it("renders username/email input without placeholder and toggles password visibility with the eye button", () => {
    render(<AdminLogin />);

    const emailInput = screen.getByLabelText("Email Address") as HTMLInputElement;
    const passwordInput = screen.getByLabelText("Password") as HTMLInputElement;
    const toggleBtn = screen.getByRole("button", { name: "Show password" });

    expect(emailInput.getAttribute("placeholder")).toBeNull();
    expect(passwordInput.type).toBe("password");

    fireEvent.click(toggleBtn);
    expect(passwordInput.type).toBe("text");
    expect(screen.getByRole("button", { name: "Hide password" })).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(passwordInput.type).toBe("password");
  });

  it("disables submit button with spinner while authenticating and keeps it disabled during dashboard redirect", async () => {
    mutateMock.mockImplementation((_data: any, opts: any) => {
      opts?.onSuccess?.({
        data: { user: { role: "admin" } },
      });
    });

    render(<AdminLogin />);

    fireEvent.change(screen.getByLabelText("Email Address"), {
      target: { value: "staff@store4riders.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret123" },
    });

    const submitBtn = screen.getByRole("button", { name: "Secure Login" }) as HTMLButtonElement;
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/admin");
    });

    const loadingBtn = screen.getByRole("button", { name: /Opening Dashboard/i }) as HTMLButtonElement;
    expect(loadingBtn.disabled).toBe(true);
    expect(loadingBtn.querySelector("svg.animate-spin")).not.toBeNull();
  });

  it("shows disabled spinner state when loginMutation.isPending is true", () => {
    useLoginMock.mockReturnValue({
      mutate: mutateMock,
      isPending: true,
    });

    render(<AdminLogin />);

    const btn = screen.getByRole("button", { name: /Authenticating/i }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.querySelector("svg.animate-spin")).not.toBeNull();
  });
});
