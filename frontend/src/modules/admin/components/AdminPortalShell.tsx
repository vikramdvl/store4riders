import React from "react";
import Image from "next/image";

interface AdminPortalShellProps {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
}

/**
 * Shared layout shell for Staff/Admin authentication flows (Login, Forgot Password, Reset Password).
 */
export function AdminPortalShell({
  title = "Admin Portal",
  subtitle,
  children,
}: AdminPortalShellProps) {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-slate-900 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden">
        <div className="bg-slate-950 p-6 flex flex-col items-center justify-center border-b-4 border-brand">
          <div className="w-48 h-12 relative mb-4 bg-white rounded-lg p-2 shadow-inner">
            <Image
              src="/Store4riders-Logo.webp"
              alt="Store4Riders Logo"
              fill
              sizes="192px"
              priority
              loading="eager"
              className="object-contain p-1"
            />
          </div>
          <h1 className="text-white font-sans font-bold text-xl tracking-widest uppercase text-center">
            {title}
          </h1>
          {subtitle && (
            <p className="text-slate-400 text-xs mt-1.5 text-center">{subtitle}</p>
          )}
        </div>

        <div className="p-8">
          {children}
          <div className="mt-6 text-center">
            <p className="text-xs text-slate-400 font-medium">
              Authorized personnel only. All access is logged.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
