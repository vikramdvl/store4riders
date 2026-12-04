"use client";

import React, { useRef, useState } from "react";

export interface OtpCodeInputProps {
  id: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  length?: number;
  disabled?: boolean;
  hasError?: boolean;
  describedBy?: string;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

/**
 * Standard multi-box OTP input backed by a single accessible `<input>` element.
 * Supports `autocomplete="one-time-code"`, paste, backspace, and mobile numeric keypad
 * while rendering individual digit boxes matching `length`.
 */
export function OtpCodeInput({
  id,
  name = "otp",
  value,
  onChange,
  onBlur,
  length = 6,
  disabled = false,
  hasError = false,
  describedBy,
  autoFocus = false,
  inputRef,
}: OtpCodeInputProps) {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const resolvedRef = inputRef ?? internalRef;
  const [isFocused, setIsFocused] = useState(false);

  const cleanValue = value.replace(/\D/g, "").slice(0, length);
  const activeIndex = Math.min(cleanValue.length, length - 1);

  return (
    <div className="relative w-full">
      {/* Visual digit boxes */}
      <div
        aria-hidden="true"
        className="grid gap-1.5 sm:gap-2.5 w-full"
        style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}
      >
        {Array.from({ length }).map((_, index) => {
          const digit = cleanValue[index] || "";
          const isCurrent = isFocused && index === activeIndex;
          const isFilled = digit !== "";

          return (
            <div
              key={index}
              className={`h-12 sm:h-13 flex items-center justify-center rounded-md border text-lg sm:text-xl font-mono font-bold transition-colors select-none ${
                hasError
                  ? "border-red-500 bg-red-50/30 text-red-700"
                  : isCurrent
                    ? "border-banner ring-2 ring-banner/20 bg-white text-neutral-900"
                    : isFilled
                      ? "border-neutral-400 bg-white text-neutral-900"
                      : "border-neutral-300 bg-neutral-50/60 text-neutral-400"
              } ${disabled ? "opacity-60" : ""}`}
            >
              {digit ? (
                <span>{digit}</span>
              ) : isCurrent ? (
                <span className="w-0.5 h-5 bg-banner animate-pulse" />
              ) : (
                <span className="text-neutral-300 text-sm">•</span>
              )}
            </div>
          );
        })}
      </div>

      {/* Single transparent input overlaid for native autofill, paste, keyboard, and a11y */}
      <input
        ref={resolvedRef}
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern={`\\d{${length}}`}
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="done"
        required
        autoFocus={autoFocus}
        disabled={disabled}
        value={cleanValue}
        onChange={(e) => {
          const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, length);
          onChange(digitsOnly);
        }}
        onFocus={() => setIsFocused(true)}
        onBlur={() => {
          setIsFocused(false);
          onBlur?.();
        }}
        aria-invalid={hasError ? "true" : "false"}
        aria-describedby={describedBy}
        aria-label={`${length}-digit verification code`}
        className="absolute inset-0 w-full h-full opacity-0 cursor-text disabled:cursor-not-allowed text-base"
      />
    </div>
  );
}

export default OtpCodeInput;
