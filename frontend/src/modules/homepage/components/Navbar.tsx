"use client";

import React, { useState, useEffect, useRef, useMemo, Suspense } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Bars3Icon, ShoppingBagIcon, MagnifyingGlassIcon, XMarkIcon, HeartIcon, UserIcon } from "@heroicons/react/24/outline";
import { NavbarProps } from "../types/homepage.types";
import { useCartStore } from "@/stores/useCartStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { useUIStore } from "@/stores/useUIStore";
import { useLogout } from "@/core/hooks/useAuth";
import { useNavBrands } from "@/core/hooks/useBrands";
import { useNavCategoryTree } from "@/core/hooks/useCategories";
import { SearchAutocomplete } from "@/modules/search/components/SearchAutocomplete";
import { DEFAULT_NAV_ITEMS } from "./navbar/nav.constants";
import { resolveStorefrontNavItems } from "./navbar/navOverlay.utils";
import { NavDesktopLinks } from "./navbar/NavDesktopLinks";
import { NavUserMenu } from "./navbar/NavUserMenu";

const NavMobileDrawer = dynamic(
  () => import("./navbar/NavMobileDrawer").then((mod) => mod.NavMobileDrawer),
  { ssr: false }
);

/**
 * Navbar — thin orchestration shell.
 * All visual sub-sections live in ./navbar/:
 *   NavDesktopLinks  → desktop links + mega menu
 *   NavUserMenu      → desktop user dropdown
 *   NavMobileDrawer  → mobile slide-in drawer
 *   nav.constants    → DEFAULT_NAV_ITEMS data
 */
export const Navbar: React.FC<NavbarProps> = ({
  logoText = "Store4Riders",
  navItems,
  onSearch,
  onAccountClick,
  theme = "dark-solid",
  hasTopBanner = true,
}) => {
  const items = useCartStore((state) => state.items);
  const { user, isAuthenticated } = useAuthStore();
  const router = useRouter();
  const logoutMutation = useLogout();

  const handleLogout = () => {
    setIsUserMenuOpen(false);
    setIsMobileMenuOpen(false);
    logoutMutation.mutate();
  };

  const [mounted, setMounted] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const isMobileMenuOpen = useUIStore((state) => state.isMobileMenuOpen);
  const setIsMobileMenuOpen = useUIStore((state) => state.setIsMobileMenuOpen);
  const [hasOpenedMobileMenu, setHasOpenedMobileMenu] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);

  useEffect(() => {
    if (isMobileMenuOpen) setHasOpenedMobileMenu(true);
  }, [isMobileMenuOpen]);
  const [hoveredNavId, setHoveredNavId] = useState<string | null>(null);
  const [hoveredMenuId, setHoveredMenuId] = useState<string | null>(null);
  const userMenuRef = useRef<HTMLDivElement>(null!);
  const navCloseTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleNavEnter = (id: string, hasMega: boolean) => {
    setShouldLoadNavData(true);
    if (navCloseTimeoutRef.current) {
      clearTimeout(navCloseTimeoutRef.current);
      navCloseTimeoutRef.current = null;
    }
    setHoveredNavId(id);
    setHoveredMenuId(hasMega ? id : null);
  };

  const handleNavLeave = () => {
    if (navCloseTimeoutRef.current) {
      clearTimeout(navCloseTimeoutRef.current);
    }
    navCloseTimeoutRef.current = setTimeout(() => {
      setHoveredNavId(null);
      setHoveredMenuId(null);
    }, 200);
  };

  useEffect(() => {
    return () => {
      if (navCloseTimeoutRef.current) clearTimeout(navCloseTimeoutRef.current);
    };
  }, []);

  useEffect(() => { setMounted(true); }, []);

  // Prevent body scroll when mobile drawer is open
  useEffect(() => {
    document.body.style.overflow = isMobileMenuOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [isMobileMenuOpen]);

  // Optimized scroll listener (rAF-based, zero jitter)
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          setIsScrolled(window.scrollY > 20);
          ticking = false;
        });
        ticking = true;
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close user menu on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const [shouldLoadNavData, setShouldLoadNavData] = useState(false);

  useEffect(() => {
    if (isMobileMenuOpen || isMobileSearchOpen) {
      setShouldLoadNavData(true);
    }
  }, [isMobileMenuOpen, isMobileSearchOpen]);

  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const idleId = win.requestIdleCallback(() => setShouldLoadNavData(true), { timeout: 1500 });
      return () => {
        if (typeof win.cancelIdleCallback === "function") {
          win.cancelIdleCallback(idleId);
        }
      };
    }
    const timer = setTimeout(() => setShouldLoadNavData(true), 1200);
    return () => clearTimeout(timer);
  }, []);

  const totalItemCount = mounted ? items.reduce((sum, i) => sum + (i.quantity || 1), 0) : 0;
  const isLight = theme === "light" || (theme !== "dark-solid" && isScrolled);
  
  const { data: dbBrands, isError: isBrandsError } = useNavBrands(true, { enabled: shouldLoadNavData });
  const { data: dbCategories, isError: isCategoriesError } = useNavCategoryTree({ enabled: shouldLoadNavData });

  // Prevent flashing unfiltered DEFAULT_NAV_ITEMS while initial DB visibility state is still loading
  const isBrandsSyncing = !navItems && dbBrands === undefined && !isBrandsError;
  const isCategoriesSyncing = !navItems && dbCategories === undefined && !isCategoriesError;

  // Preserves strict DEFAULT_NAV_ITEMS structure, overlaying dynamic subcategories, badges & visibility from DB
  const activeNavItems = useMemo(() => {
    const baseItems = navItems || DEFAULT_NAV_ITEMS;
    return resolveStorefrontNavItems(baseItems, dbBrands, dbCategories);
  }, [navItems, dbBrands, dbCategories]);

  return (
    <>
      <header
        onMouseEnter={() => setShouldLoadNavData(true)}
        onFocus={() => setShouldLoadNavData(true)}
        onTouchStart={() => setShouldLoadNavData(true)}
        className={`w-full z-50 ${theme === "dark-solid"
            ? "sticky top-0 bg-[#161616]"
            : theme === "light"
              ? "sticky top-0"
              : `fixed left-0 right-0 transition-all duration-300 ${isScrolled ? "top-0" : hasTopBanner ? "top-[36px] sm:top-[40px]" : "top-0"}`
          }`}
      >
        {/* Glassmorphic backdrop */}
        <div
          className={`absolute inset-0 transition-all duration-300 ease-in-out pointer-events-none ${theme === "dark-solid"
              ? "bg-[#161616] border-b border-[#2a2a2a] shadow-sm"
              : theme === "light"
                ? "bg-white/95 backdrop-blur-md border-b border-neutral-200/80 shadow-[0_1px_8px_rgba(0,0,0,0.04)]"
                : isScrolled
                  ? "opacity-100 bg-white/90 backdrop-blur-md border-b border-neutral-200/60 shadow-sm"
                  : "opacity-0 bg-white/0"
            }`}
        />

        <nav className="relative z-10 w-full max-w-[1600px] 2xl:max-w-[1720px] mx-auto px-3 sm:px-4 lg:px-2.5 xl:px-4 2xl:px-6 py-2 sm:py-2.5 xl:py-3 flex items-center justify-between gap-1.5 lg:gap-2 xl:gap-3 2xl:gap-5">
                    {/* Logo (Fades out on mobile when search is open) */}
          <Link
            href="/"
            className={`shrink-0 items-center group transition-all duration-200 cursor-pointer ${isMobileSearchOpen ? "opacity-0 pointer-events-none lg:flex lg:opacity-100 lg:pointer-events-auto" : "flex opacity-100"
              }`}
          >
            <div className="relative h-[31.74px] w-[119.6px] sm:h-[36.8px] sm:w-[138px] md:h-[41.4px] md:w-[155px] lg:h-[34px] lg:w-[128px] xl:h-[42px] xl:w-[158px] 2xl:h-[46px] 2xl:w-[175px] transition-transform duration-300 group-hover:scale-105 will-change-transform rounded-xs overflow-hidden">
              <Image
                src="/Store4riders-Logo.webp"
                alt={logoText || "Store4Riders Logo"}
                fill
                className="object-contain object-left"
                sizes="(max-width: 768px) 160px, 200px"
                priority
                unoptimized
              />
            </div>
          </Link>

          {/* Desktop nav links */}
          <NavDesktopLinks
            items={activeNavItems}
            isLight={isLight}
            isDarkSolid={theme === "dark-solid"}
            hoveredNavId={hoveredNavId}
            hoveredMenuId={hoveredMenuId}
            isBrandsSyncing={isBrandsSyncing}
            isCategoriesSyncing={isCategoriesSyncing}
            onNavEnter={handleNavEnter}
            onNavLeave={handleNavLeave}
          />

          {/* Right actions (Fades out on mobile when search is open) */}
          <div className={`flex items-center gap-1 sm:gap-1.5 lg:gap-1 xl:gap-2 shrink-0 transition-opacity duration-200 ${isMobileSearchOpen ? "opacity-0 pointer-events-none lg:opacity-100 lg:pointer-events-auto" : "opacity-100"
            }`}>

            {/* Desktop Search Input (Shown on lg+ desktop/tablet-landscape) */}
            <div className="hidden lg:block shrink-0">
              <Suspense fallback={<div className="w-28 sm:w-32 md:w-36 lg:w-32 xl:w-40 2xl:w-44 h-9" />}>
                <SearchAutocomplete isLight={isLight} />
              </Suspense>
            </div>

            {/* Mobile/Tablet-Portrait Search Toggle Icon */}
            <button
              type="button"
              onClick={() => setIsMobileSearchOpen(true)}
              aria-label="Search"
              suppressHydrationWarning
              className={`lg:hidden p-2 rounded-full transition-all duration-200 cursor-pointer active:scale-90 ${isLight
                  ? "text-neutral-700 hover:text-neutral-950 hover:bg-neutral-900/[0.06]"
                  : "text-white bg-black/45 backdrop-blur-md border border-white/20 hover:bg-black/70 shadow-md"
                }`}
            >
              <MagnifyingGlassIcon className="w-5 h-5 stroke-[1.75]" />
            </button>

            {/* Cart */}
            <Link
              href="/cart"
              prefetch={false}
              aria-label="Shopping Cart"
              className={`relative p-2 xl:p-2.5 rounded-full transition-all duration-200 cursor-pointer active:scale-95 ${theme === "dark-solid"
                  ? "text-white hover:text-white hover:bg-neutral-800"
                  : isLight
                  ? "text-neutral-700 hover:text-neutral-950 hover:bg-neutral-900/[0.06]"
                  : "text-white bg-black/45 backdrop-blur-md border border-white/20 hover:bg-black/70 shadow-md ring-1 ring-white/10"
                }`}
            >
              <ShoppingBagIcon className="w-5 h-5 stroke-[1.75]" />
              {totalItemCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 bg-brand text-white text-[10px] font-black w-4 h-4 rounded-full flex items-center justify-center shadow-sm">
                  {totalItemCount > 99 ? "99+" : totalItemCount}
                </span>
              )}
            </Link>

            {/* User Account Link (mobile only) */}
            <Link
              href={mounted && isAuthenticated ? "/account" : "/login"}
              prefetch={false}
              aria-label="User Account"
              suppressHydrationWarning
              className={`lg:hidden relative p-2 rounded-full transition-all duration-200 cursor-pointer active:scale-95 ${theme === "dark-solid"
                  ? "text-white hover:text-white hover:bg-neutral-800"
                  : isLight
                  ? "text-neutral-700 hover:text-neutral-950 hover:bg-neutral-900/[0.06]"
                  : "text-white bg-black/45 backdrop-blur-md border border-white/20 hover:bg-black/70 shadow-md"
                }`}
            >
              <UserIcon className="w-5 h-5 stroke-[1.75]" />
              {mounted && isAuthenticated && user && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 absolute top-1.5 right-1.5 ring-2 ring-white" />
              )}
            </Link>

            {/* User menu (desktop only) */}
            <NavUserMenu
              isLight={isLight}
              isDarkSolid={theme === "dark-solid"}
              isOpen={isUserMenuOpen}
              mounted={mounted}
              isAuthenticated={isAuthenticated}
              user={user}
              onToggle={() => {
                if (onAccountClick) onAccountClick();
                else setIsUserMenuOpen((v) => !v);
              }}
              onClose={() => setIsUserMenuOpen(false)}
              onLogout={handleLogout}
              menuRef={userMenuRef}
            />

            {/* Hamburger (mobile only) */}
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Open menu"
              suppressHydrationWarning
              className={`lg:hidden p-2.5 rounded-full transition-all active:scale-95 ${theme === "dark-solid"
                  ? "text-white hover:bg-neutral-800"
                  : isLight
                  ? "text-neutral-700 hover:bg-neutral-900/[0.06]"
                  : "text-white bg-black/55 backdrop-blur-xl border border-white/20 hover:bg-black/70 shadow-md"
                }`}
            >
              <Bars3Icon className="w-5 h-5 stroke-[2]" />
            </button>
          </div>

          {/* Mobile Full-Screen Search Modal (portaled to body so header stacking context never traps z-index) */}
          {mounted &&
            isMobileSearchOpen &&
            createPortal(
              <div className="fixed inset-0 h-[100dvh] z-[9999] lg:hidden bg-white">
                <Suspense fallback={null}>
                  <SearchAutocomplete
                    isLight={true}
                    isMobileFull={true}
                    onClose={() => setIsMobileSearchOpen(false)}
                  />
                </Suspense>
              </div>,
              document.body
            )}
        </nav>
      </header>

      {/* Mobile drawer (lazy-loaded on first menu open so framer-motion stays out of initial bundle) */}
      {hasOpenedMobileMenu && (
        <NavMobileDrawer
          isOpen={isMobileMenuOpen}
          onClose={() => setIsMobileMenuOpen(false)}
          items={activeNavItems}
          mounted={mounted}
          isAuthenticated={isAuthenticated}
          user={user}
          isBrandsSyncing={isBrandsSyncing}
          isCategoriesSyncing={isCategoriesSyncing}
          onLogout={handleLogout}
        />
      )}
    </>
  );
};

export default Navbar;
