"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import { LoginForm } from "./components/LoginForm";
import { RegisterForm } from "./components/RegisterForm";

export const AuthModule: React.FC<{ type: "login" | "register" }> = ({ type }) => {
  const isLogin = type === "login";
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = searchParams?.get("redirect");
  const redirectQuery = redirectTarget ? `?redirect=${encodeURIComponent(redirectTarget)}` : "";

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  };

  return (
    <div className="w-full min-h-[100dvh] md:h-screen overflow-x-hidden md:overflow-hidden flex flex-col md:flex-row bg-white">
      
      {/* Left side: Image and Logo */}
      <div className="relative hidden md:flex md:w-1/2 h-full bg-neutral-900 overflow-hidden shrink-0">
        <Image
          src="https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=1200&q=85"
          alt="Happy rider couple"
          fill
          className="object-cover object-center opacity-90"
          sizes="50vw"
          priority
        />
        {/* Dark overlay to make logo pop */}
        <div className="absolute inset-0 bg-black/25" />
        
        {/* Brand Logo inside image */}
        <div className="absolute top-6 left-6 lg:top-10 lg:left-10 z-10">
          <Link href="/" className="flex items-center hover:opacity-90 transition-opacity">
            <Image 
              src="/Store4riders-Logo.webp" 
              alt="Store4Riders Logo" 
              width={160} 
              height={40} 
              priority
              loading="eager"
              className="object-contain" 
            />
          </Link>
        </div>
      </div>

      {/* Right side: Form Container (Fits 100vh on Desktop, scrollable on mobile) */}
      <div className="w-full md:w-1/2 flex-1 md:h-full flex flex-col items-center justify-start md:justify-center p-4 sm:p-8 lg:p-12 overflow-y-auto overflow-x-hidden lg:overflow-hidden relative min-w-0">
        
        {/* Desktop Back Button */}
        <button
          type="button"
          onClick={handleBack}
          aria-label="Go back"
          className="hidden md:inline-flex items-center gap-1.5 absolute top-6 left-6 lg:top-10 lg:left-10 px-3 py-1.5 rounded-full text-xs font-semibold text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 border border-neutral-200/80 transition-colors cursor-pointer"
        >
          <ArrowLeftIcon className="w-3.5 h-3.5 stroke-[2]" />
          <span>Back</span>
        </button>

        {/* Mobile Logo + Back */}
        <div className="w-full mb-4 md:hidden flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center shrink-0">
            <Image 
              src="/Store4riders-Logo.webp" 
              alt="Store4Riders Logo" 
              width={150} 
              height={38} 
              priority
              loading="eager"
              className="object-contain mix-blend-multiply" 
            />
          </Link>
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-neutral-700 hover:text-neutral-900 bg-neutral-100 hover:bg-neutral-200/80 transition-colors cursor-pointer"
          >
            <ArrowLeftIcon className="w-3.5 h-3.5 stroke-[2]" />
            <span>Back</span>
          </button>
        </div>

        <div className="w-full max-w-sm lg:max-w-md flex flex-col gap-6 my-auto py-8 md:py-0">
          {/* Header */}
          <div className="flex flex-col gap-1">
            <h1 className="font-sans font-black text-3xl lg:text-4xl text-neutral-900 tracking-wide uppercase">
              {isLogin ? "HEY RIDER!" : "JOIN THE PACK"}
            </h1>
            <p className="text-xs lg:text-sm text-neutral-500 font-medium">
              {isLogin 
                ? "Enter your credentials to access your rider account" 
                : "Create your account to track orders and save gear"}
            </p>
          </div>
          
          {/* Form */}
          {isLogin ? <LoginForm /> : <RegisterForm />}
          
          {/* Switch link preserving checkout redirect query */}
          <div className="pt-2 text-left">
            <span className="text-neutral-500 font-sans text-sm lg:text-base">
              {isLogin ? "Don't have an account? " : "Already have an account? "}
            </span>
            <Link 
              href={isLogin ? `/register${redirectQuery}` : `/login${redirectQuery}`} 
              className="font-sans text-sm lg:text-base text-neutral-900 font-bold underline decoration-1 underline-offset-4 hover:text-banner transition-colors"
            >
              {isLogin ? "Register here" : "Login here"}
            </Link>
          </div>
        </div>
      </div>

    </div>
  );
};

export default AuthModule;
