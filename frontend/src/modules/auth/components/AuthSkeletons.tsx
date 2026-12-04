import React from "react";

export function ForgotPasswordFormSkeleton() {
  return (
    <div className="space-y-5 w-full animate-pulse" aria-hidden="true">
      <div className="space-y-2">
        <div className="h-4 w-24 bg-neutral-200 rounded" />
        <div className="h-11 w-full bg-neutral-100 rounded-md border border-neutral-200" />
      </div>
      <div className="h-12 w-full bg-neutral-200 rounded-md" />
      <div className="h-4 w-28 mx-auto bg-neutral-100 rounded" />
    </div>
  );
}

export function PasswordCardPageSkeleton({ fields = 1 }: { fields?: 1 | 2 }) {
  return (
    <div
      className="min-h-[100dvh] bg-neutral-50 flex flex-col justify-center px-4 py-8 sm:py-12 sm:px-6 lg:px-8 overflow-x-hidden"
      aria-hidden="true"
    >
      <div className="mx-auto w-full max-w-md flex flex-col items-center animate-pulse">
        <div className="h-11 w-44 bg-neutral-200 rounded mb-2" />
        <div className="mt-4 h-8 w-52 bg-neutral-200 rounded" />
        <div className="mt-2 h-4 w-64 bg-neutral-100 rounded" />
      </div>

      <div className="mt-6 sm:mt-8 mx-auto w-full max-w-md min-w-0">
        <div className="bg-white py-6 px-4 shadow-sm rounded-lg sm:py-8 sm:px-10 border border-neutral-200 animate-pulse space-y-5">
          {Array.from({ length: fields }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="h-4 w-28 bg-neutral-200 rounded" />
              <div className="h-11 w-full bg-neutral-100 rounded-md border border-neutral-200" />
            </div>
          ))}
          <div className="h-12 w-full bg-neutral-200 rounded-md" />
          <div className="h-4 w-28 mx-auto bg-neutral-100 rounded" />
        </div>
      </div>
    </div>
  );
}

export function AuthSplitPageSkeleton({ fields = 2 }: { fields?: 2 | 3 }) {
  return (
    <div
      className="w-full min-h-[100dvh] md:h-screen overflow-x-hidden md:overflow-hidden flex flex-col md:flex-row bg-white"
      aria-hidden="true"
    >
      <div className="hidden md:flex md:w-1/2 h-full bg-neutral-900 shrink-0 relative">
        <div className="absolute top-6 left-6 lg:top-10 lg:left-10 h-10 w-40 bg-neutral-800 rounded animate-pulse" />
      </div>

      <div className="w-full md:w-1/2 flex-1 md:h-full flex flex-col items-center justify-start md:justify-center p-4 sm:p-8 lg:p-12">
        <div className="w-full mb-4 md:hidden flex items-center justify-between animate-pulse">
          <div className="h-9 w-36 bg-neutral-200 rounded" />
          <div className="h-7 w-16 bg-neutral-100 rounded-full" />
        </div>

        <div className="w-full max-w-sm lg:max-w-md flex flex-col gap-6 my-auto py-8 md:py-0 animate-pulse">
          <div className="space-y-2">
            <div className="h-9 w-52 bg-neutral-200 rounded" />
            <div className="h-4 w-64 bg-neutral-100 rounded" />
          </div>

          <div className="space-y-4">
            {Array.from({ length: fields }).map((_, idx) => (
              <div key={idx} className="space-y-1.5">
                <div className="h-3 w-24 bg-neutral-200 rounded" />
                <div className="h-11 w-full bg-neutral-100 rounded-xs border border-neutral-200" />
              </div>
            ))}
            <div className="h-12 w-full bg-neutral-200 rounded-xs mt-2" />
          </div>

          <div className="h-4 w-48 bg-neutral-100 rounded" />
        </div>
      </div>
    </div>
  );
}
