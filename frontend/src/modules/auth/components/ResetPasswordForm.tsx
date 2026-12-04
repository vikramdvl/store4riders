"use client";

import React, { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useResetPassword } from "@/core/hooks/useAuth";
import { extractApiErrorInfo } from "@/core/utils/apiError";
import { PASSWORD_SYMBOL_REGEX, strongPasswordSchema } from "@store4riders/shared-validation";
import { EyeIcon, EyeSlashIcon, CheckCircleIcon, XCircleIcon } from "@heroicons/react/24/solid";

const resetPasswordSchema = z.object({
  password: strongPasswordSchema,
  confirmPassword: z.string().min(1, "Please confirm your new password"),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

type ResetPasswordInputs = z.infer<typeof resetPasswordSchema>;

interface ResetPasswordFormProps {
  token: string;
  scope?: "admin" | "customer";
  redirectTo?: string;
}

export default function ResetPasswordForm({
  token,
  scope = "customer",
  redirectTo,
}: ResetPasswordFormProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const passwordId = useId();
  const passwordRulesId = useId();
  const passwordErrorId = useId();
  const confirmId = useId();
  const confirmErrorId = useId();

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<ResetPasswordInputs>({
    resolver: zodResolver(resetPasswordSchema),
    mode: "onTouched",
  });

  const resetMutation = useResetPassword({ scope, redirectTo });
  const passwordValue = watch("password", "");

  const hasMinLength = passwordValue.length >= 8;
  const hasNumber = /\d/.test(passwordValue);
  const hasUpperAndLowerCase = /[a-z]/.test(passwordValue) && /[A-Z]/.test(passwordValue);
  const hasSymbol = PASSWORD_SYMBOL_REGEX.test(passwordValue);

  const ValidationItem = ({ isValid, text }: { isValid: boolean; text: string }) => (
    <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 min-w-0">
      {isValid ? (
        <CheckCircleIcon className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
      ) : (
        <XCircleIcon className="w-3.5 h-3.5 text-neutral-300 shrink-0" aria-hidden="true" />
      )}
      <span className={`break-words ${isValid ? "text-neutral-700 font-medium" : ""}`}>{text}</span>
    </div>
  );

  const onSubmit = (data: ResetPasswordInputs) => {
    if (resetMutation.isPending) return;
    setServerError(null);
    resetMutation.mutate(
      { token, password: data.password },
      {
        onError: (err: any) => {
          setServerError(
            extractApiErrorInfo(err, "Failed to reset password. Link may be expired.").message
          );
        },
      }
    );
  };

  return (
    <form noValidate method="POST" onSubmit={handleSubmit(onSubmit)} className="space-y-5 w-full min-w-0">
      {serverError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-medium rounded-md break-words"
        >
          {serverError}
        </div>
      )}

      <div>
        <label htmlFor={passwordId} className="block text-sm font-medium text-neutral-700">
          New Password
        </label>
        <div id={passwordRulesId} className="flex flex-col gap-1 pt-1.5 pb-2">
          <ValidationItem isValid={hasMinLength} text="Minimum 8 characters" />
          <ValidationItem isValid={hasNumber} text="Must contain at least 1 number" />
          <ValidationItem isValid={hasUpperAndLowerCase} text="Must contain capital and lowercase letters" />
          <ValidationItem isValid={hasSymbol} text="Must contain at least 1 special character" />
        </div>
        <div className="relative">
          <input
            id={passwordId}
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            enterKeyHint="next"
            aria-invalid={errors.password ? "true" : "false"}
            aria-describedby={errors.password ? `${passwordRulesId} ${passwordErrorId}` : passwordRulesId}
            {...register("password")}
            className={`appearance-none block w-full min-h-[44px] px-3 py-2 border ${
              errors.password ? "border-red-500 bg-red-50/20" : "border-neutral-300"
            } rounded-md shadow-sm placeholder-neutral-400 focus:outline-none focus:ring-banner focus:border-banner text-base sm:text-sm pr-11`}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-pressed={showPassword}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-0 px-3 flex items-center text-neutral-400 hover:text-neutral-600 cursor-pointer"
          >
            {showPassword ? (
              <EyeIcon className="h-5 w-5" aria-hidden="true" />
            ) : (
              <EyeSlashIcon className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
        {errors.password && (
          <p id={passwordErrorId} role="alert" className="mt-2 text-xs sm:text-sm text-red-600 font-medium">
            {errors.password.message}
          </p>
        )}
      </div>

      <div>
        <label htmlFor={confirmId} className="block text-sm font-medium text-neutral-700">
          Confirm New Password
        </label>
        <div className="mt-1">
          <input
            id={confirmId}
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            enterKeyHint="done"
            aria-invalid={errors.confirmPassword ? "true" : "false"}
            aria-describedby={errors.confirmPassword ? confirmErrorId : undefined}
            {...register("confirmPassword")}
            className={`appearance-none block w-full min-h-[44px] px-3 py-2 border ${
              errors.confirmPassword ? "border-red-500 bg-red-50/20" : "border-neutral-300"
            } rounded-md shadow-sm placeholder-neutral-400 focus:outline-none focus:ring-banner focus:border-banner text-base sm:text-sm`}
          />
        </div>
        {errors.confirmPassword && (
          <p id={confirmErrorId} role="alert" className="mt-2 text-xs sm:text-sm text-red-600 font-medium">
            {errors.confirmPassword.message}
          </p>
        )}
      </div>

      <div>
        <button
          type="submit"
          disabled={resetMutation.isPending}
          className="w-full min-h-[48px] flex items-center justify-center gap-2 py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-banner hover:bg-orange-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-banner disabled:opacity-70 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {resetMutation.isPending ? (
            <>
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" aria-hidden="true" />
              <span>Resetting...</span>
            </>
          ) : (
            "Reset Password"
          )}
        </button>
      </div>
    </form>
  );
}
