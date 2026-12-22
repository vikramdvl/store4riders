"use client";

import React, { useState, useCallback, useEffect } from "react";
import Modal from "./Modal";
import Button from "./Button";

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "warning" | "primary";
  onConfirm: () => void | Promise<void>;
}

export interface PromptDialogOptions {
  title: string;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: (value: string) => void | Promise<void>;
}

export function useConfirmDialog() {
  const [state, setState] = useState<ConfirmDialogOptions | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const askConfirm = useCallback((options: ConfirmDialogOptions) => {
    setState(options);
  }, []);

  const closeConfirm = useCallback(() => {
    if (!isLoading) {
      setState(null);
    }
  }, [isLoading]);

  const handleConfirm = useCallback(async () => {
    if (!state) return;
    setIsLoading(true);
    try {
      await state.onConfirm();
      setState((prev) => (prev === state ? null : prev));
    } finally {
      setIsLoading(false);
    }
  }, [state]);

  return {
    confirmState: state,
    isConfirmLoading: isLoading,
    askConfirm,
    closeConfirm,
    handleConfirm,
  };
}

export function ConfirmModal({
  state,
  isLoading = false,
  onClose,
  onConfirm,
}: {
  state: ConfirmDialogOptions | null;
  isLoading?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const variant = state?.variant ?? "danger";
  const confirmBtnClass =
    variant === "danger"
      ? "bg-red-600 hover:bg-red-700 text-white"
      : variant === "warning"
      ? "bg-amber-600 hover:bg-amber-700 text-white"
      : "bg-slate-900 hover:bg-black text-white";

  return (
    <Modal
      isOpen={Boolean(state)}
      onClose={onClose}
      title={state?.title || "Confirm Action"}
      maxWidth="max-w-md"
      zIndex="z-[150]"
    >
      <div className="space-y-5">
        <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
          {state?.message}
        </p>
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isLoading}
            className="text-xs font-bold uppercase tracking-wider px-4 py-2"
          >
            {state?.cancelLabel || "Cancel"}
          </Button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading}
            className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-60 cursor-pointer ${confirmBtnClass}`}
          >
            {isLoading ? "Processing..." : state?.confirmLabel || "Confirm"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function usePromptDialog() {
  const [state, setState] = useState<PromptDialogOptions | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const askPrompt = useCallback((options: PromptDialogOptions) => {
    setState(options);
  }, []);

  const closePrompt = useCallback(() => {
    if (!isLoading) {
      setState(null);
    }
  }, [isLoading]);

  const handlePromptConfirm = useCallback(
    async (value: string) => {
      if (!state) return;
      setIsLoading(true);
      try {
        await state.onConfirm(value);
        setState(null);
      } finally {
        setIsLoading(false);
      }
    },
    [state]
  );

  return {
    promptState: state,
    isPromptLoading: isLoading,
    askPrompt,
    closePrompt,
    handlePromptConfirm,
  };
}

export function PromptModal({
  state,
  isLoading = false,
  onClose,
  onConfirm,
}: {
  state: PromptDialogOptions | null;
  isLoading?: boolean;
  onClose: () => void;
  onConfirm: (value: string) => void;
}) {
  const [inputValue, setInputValue] = useState("");

  useEffect(() => {
    if (state) {
      setInputValue(state.defaultValue || "");
    }
  }, [state]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    onConfirm(trimmed);
  };

  return (
    <Modal
      isOpen={Boolean(state)}
      onClose={onClose}
      title={state?.title || "Enter Value"}
      maxWidth="max-w-md"
      zIndex="z-[150]"
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        {state?.label && (
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
            {state.label}
          </label>
        )}
        <input
          type="text"
          autoFocus
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder={state?.placeholder || "Enter value..."}
          className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
        />
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isLoading}
            className="text-xs font-bold uppercase tracking-wider px-4 py-2"
          >
            {state?.cancelLabel || "Cancel"}
          </Button>
          <button
            type="submit"
            disabled={isLoading || !inputValue.trim()}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isLoading ? "Saving..." : state?.confirmLabel || "Submit"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
