"use client";
import React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useLogin } from "@/core/hooks/useAuth";
import { getAdminLoginPath } from "@/core/api/client";
import { useRetryCountdown } from "@/core/hooks/useRetryCountdown";
import { extractApiErrorInfo } from "@/core/utils/apiError";
import { RateLimitNotice } from "@/components/ui/RateLimitNotice";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuthStore } from "@/stores/useAuthStore";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { AdminPortalShell } from "./AdminPortalShell";

const adminLoginSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

type AdminLoginInputs = z.infer<typeof adminLoginSchema>;

export function AdminLogin() {
  const router = useRouter();
  const { isAuthenticated, user } = useAuthStore();
  const loginMutation = useLogin({ disableRedirect: true, scope: "admin" });
  const [showPassword, setShowPassword] = React.useState(false);
  const [isRedirecting, setIsRedirecting] = React.useState(false);
  const [rateLimitMessage, setRateLimitMessage] = React.useState<string | null>(null);
  const { retryAfterSeconds, formattedWait, isCoolingDown, startCountdown } = useRetryCountdown(0);

  const isSubmitting = loginMutation.isPending || isRedirecting;

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AdminLoginInputs>({
    resolver: zodResolver(adminLoginSchema),
  });

  // If already logged in as admin, redirect to dashboard
  React.useEffect(() => {
    if (isAuthenticated && user?.role && user.role !== "customer") {
      setIsRedirecting(true);
      router.replace("/admin");
    }
  }, [isAuthenticated, user, router]);

  const onSubmit = (data: AdminLoginInputs) => {
    if (isSubmitting || isCoolingDown) return;
    setRateLimitMessage(null);

    // Override the useLogin hook's default redirect behavior by handling it here
    loginMutation.mutate(data, {
      onSuccess: (res) => {
        setIsRedirecting(true);
        if (res?.data?.user?.role && res.data.user.role !== "customer") {
          router.replace("/admin");
        } else {
          // Reject customer login attempts on the Admin Portal
          useAuthStore.getState().logout();
          router.replace("/");
        }
      },
      onError: (err: any) => {
        setIsRedirecting(false);
        const info = extractApiErrorInfo(err, "Invalid email or password");
        if (info.isRateLimited && info.retryAfterSeconds) {
          startCountdown(info.retryAfterSeconds);
          setRateLimitMessage(info.message);
        }
      },
    });
  };

  return (
    <AdminPortalShell title="Admin Portal">
      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
        <RateLimitNotice retryAfterSeconds={retryAfterSeconds} message={rateLimitMessage} />
        <div>
          <label
            htmlFor="admin-email"
            className="block text-sm font-bold text-slate-700 mb-1.5 uppercase tracking-wide"
          >
            Email Address
          </label>
          <input
            id="admin-email"
            type="email"
            autoComplete="username"
            disabled={isSubmitting}
            {...register("email")}
            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand transition-all disabled:opacity-60 disabled:cursor-not-allowed"
          />
          {errors.email && (
            <p className="text-brand text-xs mt-1.5 font-medium">{errors.email.message}</p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="admin-password"
              className="block text-sm font-bold text-slate-700 uppercase tracking-wide"
            >
              Password
            </label>
            <Link
              href={`${getAdminLoginPath()}/forgot-password`}
              className="text-xs font-semibold text-brand hover:underline"
            >
              Forgot Password?
            </Link>
          </div>
          <div className="relative">
            <input
              id="admin-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              disabled={isSubmitting}
              {...register("password")}
              className="w-full px-4 py-3 pr-12 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              placeholder="••••••••"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              disabled={isSubmitting}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
            </button>
          </div>
          {errors.password && (
            <p className="text-brand text-xs mt-1.5 font-medium">{errors.password.message}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting || isCoolingDown}
          className="w-full bg-brand text-white font-bold uppercase tracking-widest py-3.5 rounded-lg mt-2 hover:bg-orange-700 transition-colors disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
              <span>{isRedirecting ? "Opening Dashboard..." : "Authenticating..."}</span>
            </>
          ) : isCoolingDown ? (
            <span>Try again in {formattedWait}</span>
          ) : (
            "Secure Login"
          )}
        </button>
      </form>
    </AdminPortalShell>
  );
}
