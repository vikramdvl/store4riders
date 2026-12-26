"use client";

import React, { useState, useEffect, useRef } from "react";
import { preload, preconnect } from "react-dom";
import Link from "next/link";
import Image from "next/image";

// Permanent payment gateway vector icons - preloaded into browser memory cache on checkout entry
const PAYMENT_GATEWAY_ICONS = [
  "/icons/payment/payu.svg",
  "/icons/payment/upi.svg",
  "/icons/payment/gpay.svg",
  "/icons/payment/phonepe.svg",
  "/icons/payment/paytm.svg",
  "/icons/payment/visa.svg",
  "/icons/payment/mastercard.svg",
  "/icons/payment/rupay.svg",
];

if (typeof window !== "undefined") {
  PAYMENT_GATEWAY_ICONS.forEach((src) => {
    preload(src, { as: "image", type: "image/svg+xml" });
  });
  if (typeof preconnect === "function") {
    ["https://secure.payu.in", "https://secure.ccavenue.com", "https://pay.snapmint.com"].forEach((origin) => {
      preconnect(origin);
    });
  }
}
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { reportCheckoutClientError } from "@/core/utils/checkoutTelemetry";
import { useCartStore } from "@/stores/useCartStore";
import { formatPrice, validateIndianMobile, buildCouponItemsPayload, checkCouponCartScopeEligibility, calculateCheckoutPricing, resolveCartItemUnitPrice, resolveActiveSpecialPrice } from "@store4riders/shared-utils";
import TopBanner from "@/modules/homepage/components/TopBanner";
import Navbar from "@/modules/homepage/components/Navbar";
import Footer from "@/modules/homepage/components/Footer";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { CheckoutPersonalInfo } from "./CheckoutPersonalInfo";
import { CheckoutStepper } from "./CheckoutStepper";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import { CheckoutShippingDelivery } from "./CheckoutShippingDelivery";
import { CheckoutPaymentStep } from "./CheckoutPaymentStep";
import { DirectUpiModal } from "./DirectUpiModal";
import { PostCheckoutRegisterForm } from "./PostCheckoutRegisterForm";
import { useCheckout, syncOrderPaymentStatus } from "@/core/hooks/useCheckout";
import { useProductsBySkus } from "@/core/hooks/useProducts";
import { useValidateCoupon, usePublicCoupons } from "@/core/hooks/useCoupons";
import { useUserAddresses, useAddAddress, useUpdateAddress, useDeleteAddress } from "@/core/hooks/useAddresses";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { usePincodeLookup } from "@/core/hooks/usePincodeLookup";
import { PaymentMethodType, IUserAddress } from "@store4riders/shared-types";
import { getCartItemImage } from "@/core/utils/mediaUrlHelper";
import { resolveCatalogContentId, trackBeginCheckout, trackPurchase } from "@/core/utils/analytics";
import { CartItemImage } from "@/components/ui/CartItemImage";
import {
  getGatewayRedirectLabel,
  PAYMENT_VERIFY_RETRY_DELAYS_MS,
  formatGatewayDisplayName,
  savePendingPaymentOrder,
  loadPendingPaymentOrder,
  clearPendingPaymentOrder,
  saveGuestCheckoutDraft,
  loadGuestCheckoutDraft,
  clearGuestCheckoutDraft,
  saveConfirmedOrderSnapshot,
  loadConfirmedOrderSnapshot,
  ConfirmedOrderSnapshot,
  getActiveGatewaySession,
  setActiveGatewaySession,
  subscribePaymentWindowResult,
  publishPaymentWindowResult,
  isManagedGatewayWindow,
} from "@/core/utils/paymentSubmit";
import { 
  UserIcon, 
  TruckIcon, 
  CreditCardIcon, 
  CheckCircleIcon, 
  XMarkIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CheckIcon,
  ShieldCheckIcon,
  LockClosedIcon,
  TagIcon,
  ShoppingBagIcon,
  ClockIcon
} from "@heroicons/react/24/outline";
import { COUNTRIES } from "@/core/utils/countries";

import { useAuthStore } from "@/stores/useAuthStore";

const FALLBACK_IMAGE = "/no-image.svg";



declare global {
  interface Window {}
}

export const CheckoutPageModule = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuthStore();
  const { items, clearCart, isLoaded } = useCartStore();

  const checkoutSkus = React.useMemo(() => {
    const skus = items
      .flatMap((i) => [i.product?.sku, (i as any).sku, i.variantId, i.productId])
      .filter((s): s is string => typeof s === "string" && s.trim().length > 0);
    return Array.from(new Set(skus));
  }, [items]);
  const { data: liveCheckoutProducts = [] } = useProductsBySkus(checkoutSkus, { inStockOnly: false });

  const liveProductMap = React.useMemo(() => {
    const map = new Map<string, any>();
    for (const p of liveCheckoutProducts) {
      if (p._id) map.set(String(p._id), p);
      if (p.sku) map.set(String(p.sku), p);
      if (Array.isArray(p.variants)) {
        for (const v of p.variants) {
          if (v?.sku) map.set(String(v.sku), p);
          if (v?.id) map.set(String(v.id), p);
        }
      }
    }
    return map;
  }, [liveCheckoutProducts]);

  const resolveLiveItemPrices = (item: any) => {
    const liveProd =
      liveProductMap.get(String(item.productId)) ||
      (item.product?.sku ? liveProductMap.get(String(item.product.sku)) : undefined) ||
      (item.sku ? liveProductMap.get(String(item.sku)) : undefined) ||
      (item.variantId ? liveProductMap.get(String(item.variantId)) : undefined);
    const normVariant = item.variantId ? String(item.variantId).trim().toLowerCase() : "";
    const matchedVariant = normVariant
      ? liveProd?.variants?.find(
          (v: any) =>
            String(v.id || "").trim().toLowerCase() === normVariant ||
            String(v.sku || "").trim().toLowerCase() === normVariant
        )
      : undefined;
    const storedPrice = resolveCartItemUnitPrice(item);
    const p = (item.product || {}) as any;

    const parentDates = liveProd
      ? {
          specialPriceFromDate: liveProd.specialPriceFromDate,
          specialPriceToDate: liveProd.specialPriceToDate,
        }
      : undefined;

    let unitPrice = storedPrice;
    if (matchedVariant) {
      const vPrice = Number(matchedVariant.price || 0);
      const vSpecial = resolveActiveSpecialPrice(
        {
          basePrice: vPrice,
          specialPrice: matchedVariant.specialPrice,
          specialPriceFromDate: matchedVariant.specialPriceFromDate,
          specialPriceToDate: matchedVariant.specialPriceToDate,
        },
        undefined,
        parentDates
      );
      if (vSpecial !== undefined) {
        unitPrice = vSpecial;
      } else if (vPrice > 0) {
        unitPrice = vPrice;
      }
    } else if (liveProd) {
      const pBase = Number(liveProd.basePrice || 0);
      const pSpecial = resolveActiveSpecialPrice({
        basePrice: pBase,
        specialPrice: liveProd.specialPrice,
        ...parentDates,
      });
      if (pSpecial !== undefined) {
        unitPrice = pSpecial;
      } else if (pBase > 0) {
        unitPrice = pBase;
      }
    }

    const candidateOriginal = Number(
      matchedVariant?.price || liveProd?.basePrice || p.basePrice || item.originalPrice || 0
    );
    const originalPrice = candidateOriginal > unitPrice ? candidateOriginal : unitPrice;
    return { unitPrice, originalPrice };
  };
  const [mounted, setMounted] = useState(false);
  const { mutate: placeOrder, mutateAsync: placeOrderAsync, isPending: isPlacingOrder } = useCheckout();
  const { data: settings } = usePublicSettings({ staleTime: 30 * 1000 });
  const { data: savedAddresses = [] } = useUserAddresses();
  const { mutateAsync: addAddressAsync, isPending: isAddingAddress } = useAddAddress();
  const { mutateAsync: updateAddressAsync, isPending: isUpdatingAddress } = useUpdateAddress();
  const { mutateAsync: deleteAddressAsync } = useDeleteAddress();

  // Compute active cart subtotal with exact live price resolution
  const subtotal = items.reduce((total, item) => {
    const { unitPrice } = resolveLiveItemPrices(item);
    return total + unitPrice * item.quantity;
  }, 0);

  // Promo Coupon state
  const [couponInput, setCouponInput] = useState("");
  const [applyingCouponSource, setApplyingCouponSource] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [isMobileSummaryOpen, setIsMobileSummaryOpen] = useState(false);
  const validateCouponMutation = useValidateCoupon();
  const { data: publicCoupons = [] } = usePublicCoupons();

  // Direct UPI / Google Pay Modal State
  const [upiModalData, setUpiModalData] = useState<{
    isOpen: boolean;
    orderNumber: string;
    amount: number;
    upiUri: string;
    payeeName?: string;
    payeeVpa?: string;
  }>({
    isOpen: false,
    orderNumber: "",
    amount: 0,
    upiUri: "",
  });

  // Restore applied coupon from Cart / localStorage if user is authenticated
  useEffect(() => {
    if (!mounted || !user || appliedCoupon) return;
    try {
      const saved = localStorage.getItem("s4r_checkout_coupon");
      if (saved && items.length > 0 && subtotal > 0) {
        const parsed = JSON.parse(saved);
        const code = typeof parsed === "string" ? parsed : parsed?.code;
        if (code && !validateCouponMutation.isPending) {
          const itemsPayload = items.map((it) => ({
            productId: it.productId,
            variantId: it.variantId || null,
            quantity: it.quantity,
          }));
          validateCouponMutation.mutateAsync({
            code,
            items: itemsPayload,
            cartTotal: subtotal,
          }).then((res) => {
            setAppliedCoupon({
              code: res.code,
              discountAmount: res.discountAmount,
            });
            toast.success(`Coupon "${res.code}" applied from your cart!`);
          }).catch(() => {
            localStorage.removeItem("s4r_checkout_coupon");
          });
        }
      }
    } catch {}
  }, [mounted, user, items, subtotal]);

  // Re-validate applied coupon smoothly in-place if subtotal changes (prevents UI flash & stale discount)
  const prevSubtotalRef = useRef(subtotal);
  useEffect(() => {
    if (prevSubtotalRef.current === subtotal) return;
    prevSubtotalRef.current = subtotal;
    if (!appliedCoupon) return;

    if (items.length === 0 || subtotal <= 0) {
      setAppliedCoupon(null);
      try {
        localStorage.removeItem("s4r_checkout_coupon");
      } catch {}
      return;
    }

    let cancelled = false;
    const itemsPayload = items.map((it) => ({
      productId: it.productId,
      variantId: it.variantId || null,
      quantity: it.quantity,
    }));

    validateCouponMutation
      .mutateAsync({
        code: appliedCoupon.code,
        items: itemsPayload,
        cartTotal: subtotal,
      })
      .then((res) => {
        if (cancelled) return;
        setAppliedCoupon({
          code: res.code,
          discountAmount: res.discountAmount,
        });
        try {
          localStorage.setItem(
            "s4r_checkout_coupon",
            JSON.stringify({ code: res.code, discountAmount: res.discountAmount })
          );
        } catch {}
      })
      .catch(() => {
        if (cancelled) return;
        setAppliedCoupon(null);
        try {
          localStorage.removeItem("s4r_checkout_coupon");
        } catch {}
        toast.info("Cart updated. Promo code was removed as conditions changed.");
      });

    return () => {
      cancelled = true;
    };
  }, [subtotal, appliedCoupon, items]);

  // Combine query savedAddresses with cached user.addresses for instant zero-latency address availability
  const effectiveAddresses: IUserAddress[] = React.useMemo(() => {
    if (savedAddresses && savedAddresses.length > 0) return savedAddresses;
    if (user?.addresses && user.addresses.length > 0) return user.addresses;
    return [];
  }, [savedAddresses, user?.addresses]);

  const isSuccessParam = searchParams?.get("success") === "true";
  const isVerifyingParam = searchParams?.get("verifying") === "true";
  const isPendingUrlParam = searchParams?.get("pending") === "true";
  const isFailedParam = searchParams?.get("failed") === "true";
  const isCancelledParam = searchParams?.get("cancelled") === "true";
  const orderIdParam = searchParams?.get("orderId");
  const guestTokenParam = searchParams?.get("guestToken");
  const urlNoticeSignature = `${isVerifyingParam}:${isPendingUrlParam}:${isFailedParam}:${isCancelledParam}:${orderIdParam || ""}`;
  const hasPaymentUrlNotice = Boolean(
    isVerifyingParam || isPendingUrlParam || isFailedParam || isCancelledParam || orderIdParam
  );
  const [dismissedUrlSignature, setDismissedUrlSignature] = useState<string | null>(null);
  const isUrlNoticeActive = dismissedUrlSignature !== urlNoticeSignature;

  const activeIsVerifyingParam = isUrlNoticeActive && isVerifyingParam;
  const activeIsPendingUrlParam = isUrlNoticeActive && isPendingUrlParam;
  const activeIsFailedParam = isUrlNoticeActive && isFailedParam;
  const activeIsCancelledParam = isUrlNoticeActive && isCancelledParam;
  const hasPaymentIssue = activeIsFailedParam || activeIsCancelledParam;
  const activeOrderIdParam = isUrlNoticeActive ? orderIdParam : null;

  const [isOrderCompleted, setIsOrderCompleted] = useState(false);
  const [isItemsModalOpen, setIsItemsModalOpen] = useState(false);

  // Automatic verification & polling state when returning from PayU/CCAvenue/Snapmint in pending state
  const [verificationPhase, setVerificationPhase] = useState<
    "idle" | "gateway_window" | "verifying" | "pending_timeout" | "confirmed" | "failed" | "cancelled"
  >(
    isVerifyingParam && orderIdParam
      ? "verifying"
      : isPendingUrlParam && orderIdParam
      ? "pending_timeout"
      : "idle"
  );
  const [activeGatewayWindowOrderId, setActiveGatewayWindowOrderId] = useState<string | null>(null);
  const [gatewayWindowElapsedSec, setGatewayWindowElapsedSec] = useState(0);
  const [isCheckingWindowNow, setIsCheckingWindowNow] = useState(false);
  const gatewayWindowRef = useRef<Window | null>(null);
  const [verificationAttempt, setVerificationAttempt] = useState(1);
  const [verifiedGatewayMethod, setVerifiedGatewayMethod] = useState<string | undefined>(undefined);
  const [isCheckingVerificationNow, setIsCheckingVerificationNow] = useState(false);
  const [isNetworkWeakOrOffline, setIsNetworkWeakOrOffline] = useState(false);
  const [resolvedFailureReason, setResolvedFailureReason] = useState<string | undefined>(undefined);
  const manualVerifyTriggerRef = useRef<(() => void) | null>(null);
  const [recoveredOrderId, setRecoveredOrderId] = useState<string | null>(null);
  const [isRecoveringPendingOrder, setIsRecoveringPendingOrder] = useState(false);
  const [isRecoveryCheckDone, setIsRecoveryCheckDone] = useState(false);
  const [isCheckingPendingStatus, setIsCheckingPendingStatus] = useState(false);
  const [pendingStatusNote, setPendingStatusNote] = useState<string | null>(null);
  const totalVerifySeconds = React.useMemo(
    () => Math.max(15, Math.ceil(PAYMENT_VERIFY_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0) / 1000)),
    []
  );
  const [verifySecondsLeft, setVerifySecondsLeft] = useState(totalVerifySeconds);
  const activeVerifyOrderId = activeOrderIdParam || recoveredOrderId;

  useEffect(() => {
    if (verificationPhase !== "verifying") {
      setVerifySecondsLeft(totalVerifySeconds);
      return;
    }
    setVerifySecondsLeft(totalVerifySeconds);
    const interval = setInterval(() => {
      setVerifySecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [verificationPhase, totalVerifySeconds]);
  
  // 2-Step Checkout: 1: Details & Shipping (Scrollable), 2: Payment, 3: Success
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(
    isSuccessParam ? 3 : isPendingUrlParam || isFailedParam || isCancelledParam ? 2 : 1
  );
  const [confirmedOrder, setConfirmedOrder] = useState<ConfirmedOrderSnapshot | null>(null);
  const [confirmedGuestToken, setConfirmedGuestToken] = useState<string>(guestTokenParam || "");
  const buildAndSaveConfirmedOrderRef = useRef<((orderNum: string, method?: string, guestOrderToken?: string) => ConfirmedOrderSnapshot | void) | null>(null);

  useEffect(() => {
    if (guestTokenParam && guestTokenParam !== confirmedGuestToken) {
      setConfirmedGuestToken(guestTokenParam);
    }
  }, [guestTokenParam, confirmedGuestToken]);
  const hasTrackedBeginCheckoutRef = useRef(false);
  const trackedPurchasesRef = useRef<Set<string>>(new Set());

  const emitPurchaseAnalytics = React.useCallback(
    (ordId: string, snapshotOverride?: ConfirmedOrderSnapshot | void | null) => {
      if (!ordId || typeof window === "undefined") return;
      const storageKey = `s4r_tracked_purchase_${ordId}`;
      try {
        if (trackedPurchasesRef.current.has(ordId) || sessionStorage.getItem(storageKey)) {
          return;
        }
        trackedPurchasesRef.current.add(ordId);
        sessionStorage.setItem(storageKey, "1");
      } catch {
        if (trackedPurchasesRef.current.has(ordId)) return;
        trackedPurchasesRef.current.add(ordId);
      }

      try {
        const storedSnap = loadConfirmedOrderSnapshot();
        const snap =
          snapshotOverride ||
          confirmedOrder ||
          (storedSnap?.orderNumber === ordId ? storedSnap : null);
        const orderItems =
          snap && Array.isArray(snap.items) && snap.items.length > 0
            ? snap.items.map((it) => {
                const liveProd =
                  liveProductMap.get(String(it.id || "")) ||
                  (it.sku ? liveProductMap.get(String(it.sku)) : undefined);
                const resolvedSku = resolveCatalogContentId({
                  sku: it.sku,
                  productSku: liveProd?.sku,
                  productId: it.id,
                  selectedColor: it.selectedColor,
                  selectedSize: it.selectedSize,
                });
                return {
                  id: resolvedSku,
                  name: String(it.name || "Product"),
                  price: Number(it.price || 0),
                  quantity: Math.max(1, Number(it.quantity) || 1),
                  variant: [it.selectedColor, it.selectedSize].filter(Boolean).join(" / ") || undefined,
                };
              })
            : items.map((it) => {
                const liveProd =
                  liveProductMap.get(String(it.productId)) ||
                  (it.product?.sku ? liveProductMap.get(String(it.product.sku)) : undefined) ||
                  (it.sku ? liveProductMap.get(String(it.sku)) : undefined) ||
                  (it.variantId ? liveProductMap.get(String(it.variantId)) : undefined);
                const normVar = it.variantId ? String(it.variantId).trim().toLowerCase() : "";
                const matchedVar = normVar
                  ? liveProd?.variants?.find(
                      (v: any) =>
                        String(v.id || "").trim().toLowerCase() === normVar ||
                        String(v.sku || "").trim().toLowerCase() === normVar
                    )
                  : undefined;
                return {
                  id: resolveCatalogContentId({
                    sku: matchedVar?.sku || it.sku,
                    variantId: it.variantId,
                    productSku: liveProd?.sku || it.product?.sku,
                    productId: it.productId,
                    selectedColor: (it.product as any)?.selectedColor,
                    selectedSize: (it.product as any)?.selectedSize,
                  }),
                  name: String(it.name || it.product?.name || "Product"),
                  price: Number(it.price ?? it.product?.specialPrice ?? it.product?.basePrice ?? 0),
                  quantity: Math.max(1, Number(it.quantity) || 1),
                  brand: it.product?.brand || undefined,
                };
              });

        const orderTotal = Number(snap?.pricing?.total ?? 0);
        const orderTax = Number(snap?.pricing?.tax ?? 0);
        const orderShipping = Number(snap?.pricing?.shippingCost ?? 0);
        const orderCoupon = (snap?.pricing as any)?.couponCode || undefined;
        if (orderItems.length > 0 || orderTotal > 0) {
          trackPurchase(
            {
              orderId: ordId,
              total: orderTotal,
              tax: orderTax,
              shipping: orderShipping,
              coupon: orderCoupon,
              items: orderItems,
            },
            ordId
          );
        }
      } catch {
        // Analytics must never interrupt order confirmation
      }
    },
    [confirmedOrder, items, liveProductMap]
  );

  useEffect(() => {
    if (
      hasTrackedBeginCheckoutRef.current ||
      isSuccessParam ||
      isVerifyingParam ||
      isOrderCompleted ||
      !isLoaded ||
      items.length === 0
    ) {
      return;
    }
    hasTrackedBeginCheckoutRef.current = true;
    try {
      const checkoutItems = items.map((it) => {
        const liveProd =
          liveProductMap.get(String(it.productId)) ||
          (it.product?.sku ? liveProductMap.get(String(it.product.sku)) : undefined) ||
          (it.sku ? liveProductMap.get(String(it.sku)) : undefined) ||
          (it.variantId ? liveProductMap.get(String(it.variantId)) : undefined);
        const normVar = it.variantId ? String(it.variantId).trim().toLowerCase() : "";
        const matchedVar = normVar
          ? liveProd?.variants?.find(
              (v: any) =>
                String(v.id || "").trim().toLowerCase() === normVar ||
                String(v.sku || "").trim().toLowerCase() === normVar
            )
          : undefined;
        return {
          id: resolveCatalogContentId({
            sku: matchedVar?.sku || it.sku,
            variantId: it.variantId,
            productSku: liveProd?.sku || it.product?.sku,
            productId: it.productId,
            selectedColor: (it.product as any)?.selectedColor,
            selectedSize: (it.product as any)?.selectedSize,
          }),
          name: String(it.name || it.product?.name || "Product"),
          price: Number(it.price ?? it.product?.specialPrice ?? it.product?.basePrice ?? 0),
          quantity: Math.max(1, Number(it.quantity) || 1),
          brand: it.product?.brand || undefined,
        };
      });
      const checkoutTotal = checkoutItems.reduce((sum, it) => sum + it.price * it.quantity, 0);
      const checkoutSignature = `${checkoutItems
        .map((it) => `${it.id}:${it.quantity}:${it.price}`)
        .sort()
        .join("|")}__${checkoutTotal.toFixed(2)}`;
      const beginCheckoutStorageKey = "s4r_tracked_begin_checkout";
      try {
        if (sessionStorage.getItem(beginCheckoutStorageKey) === checkoutSignature) {
          return;
        }
        sessionStorage.setItem(beginCheckoutStorageKey, checkoutSignature);
      } catch {}
      trackBeginCheckout(checkoutItems, checkoutTotal);
    } catch {
      // Analytics must never interrupt checkout
    }
  }, [isSuccessParam, isVerifyingParam, isOrderCompleted, isLoaded, items, liveProductMap]);

  const handleDismissPaymentNotice = React.useCallback(() => {
    setDismissedUrlSignature(urlNoticeSignature);
    setVerificationPhase("idle");
    setActiveGatewayWindowOrderId(null);
    setActiveGatewaySession(null);
    gatewayWindowRef.current = null;
    setRecoveredOrderId(null);
    setResolvedFailureReason(undefined);
    setIsRecoveringPendingOrder(false);
    setIsCheckingPendingStatus(false);
    setPendingStatusNote(null);
    clearPendingPaymentOrder();
    if (typeof window !== "undefined" && (window.location.search || hasPaymentUrlNotice)) {
      window.history.replaceState(null, "", "/checkout");
    }
  }, [urlNoticeSignature, hasPaymentUrlNotice]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedSnapshot = loadConfirmedOrderSnapshot();
      if (savedSnapshot) {
        setConfirmedOrder(savedSnapshot);
      }
    }
  }, []);
  
  // Validation error alert
  const [errorMessage, setErrorMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Address state
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [isManualNewAddress, setIsManualNewAddress] = useState(false);
  const [showAddressForm, setShowAddressForm] = useState<boolean>(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [settingDefaultAddressId, setSettingDefaultAddressId] = useState<string | null>(null);
  const {
    confirmState,
    isConfirmLoading,
    askConfirm,
    closeConfirm,
    handleConfirm,
  } = useConfirmDialog();

  const handleToggleAddressForm = (show: boolean) => {
    setIsManualNewAddress(show);
    setShowAddressForm(show);
    if (!show) {
      setEditingAddressId(null);
    }
  };

  // Keep register form mounted only when a guest authenticates inside PostCheckoutRegisterForm.
  // Wait for auth hydration so already logged-in users returning from a gateway redirect never see "Sign In & Track".
  const [isAuthHydrated, setIsAuthHydrated] = useState<boolean>(() =>
    typeof useAuthStore.persist?.hasHydrated === "function"
      ? useAuthStore.persist.hasHydrated()
      : true
  );
  const [showRegisterForm, setShowRegisterForm] = useState(false);
  const [didAuthInPostCheckout, setDidAuthInPostCheckout] = useState(false);

  useEffect(() => {
    const persistApi = useAuthStore.persist;
    if (!persistApi) {
      setIsAuthHydrated(true);
      return;
    }
    if (persistApi.hasHydrated()) {
      setIsAuthHydrated(true);
      return;
    }
    const unsub = persistApi.onFinishHydration(() => {
      setIsAuthHydrated(true);
    });
    return () => {
      unsub?.();
    };
  }, []);

  useEffect(() => {
    if (!mounted || !isAuthHydrated) return;
    if (user && !didAuthInPostCheckout) {
      setShowRegisterForm(false);
      return;
    }
    if (currentStep === 3 && !user) {
      setShowRegisterForm(true);
    }
  }, [currentStep, user, mounted, isAuthHydrated, didAuthInPostCheckout]);

  const handleSetDefaultAddress = async (id: string) => {
    setSettingDefaultAddressId(id);
    setSelectedAddressId(id);
    try {
      await updateAddressAsync({ addressId: id, addressData: { isDefault: true } });
      toast.success("Default delivery address updated");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update default address");
    } finally {
      setSettingDefaultAddressId(null);
    }
  };

  const handleDeleteAddress = (id: string) => {
    askConfirm({
      title: "Delete Address",
      message: "Are you sure you want to delete this saved delivery address?",
      confirmLabel: "Delete",
      variant: "danger",
      onConfirm: async () => {
        try {
          await deleteAddressAsync(id);
          toast.success("Address deleted successfully");
          const remaining = effectiveAddresses.filter(a => (a.id || String((a as any)?._id || "")) !== id);
          if (selectedAddressId === id) {
            if (remaining.length > 0) {
              const nextAddr = remaining.find(a => a.isDefault) || remaining[0];
              setSelectedAddressId(nextAddr?.id || String((nextAddr as any)?._id || ""));
            } else {
              setSelectedAddressId(null);
              setShowAddressForm(true);
            }
          }
        } catch (err: any) {
          toast.error(err.message || "Failed to delete address");
        }
      },
    });
  };
  
  // Parse user's phone if they have one (e.g. +919876543210 -> +91, 9876543210)
  const userPhoneRaw = user?.phone || "";
  let defaultPhone = userPhoneRaw;
  if (userPhoneRaw.startsWith("+91")) defaultPhone = userPhoneRaw.slice(3);

  // Form State matching Figma Screen 1
  const [formData, setFormData] = useState({
    name: user?.name || (user?.firstName ? (user.firstName + " " + (user.lastName || "")).trim() : ""),
    countryCode: "IN",
    phone: defaultPhone,
    altPhone: "",
    email: user?.email || "",
    address: "",
    state: "",
    city: "",
    pinCode: "",
    country: "IN",
    isB2b: false,
    businessName: "",
    customerGstin: "",
  });

  // Sync contact info whenever user profile loads or changes, or from localStorage
  useEffect(() => {
    let savedContact: any = null;
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem("s4r_checkout_contact");
        if (raw) savedContact = JSON.parse(raw);
      } catch (e) {}
    }

    const userName = user?.name || (user?.firstName ? `${user.firstName} ${user.lastName || ""}`.trim() : "");
    const userEmail = user?.email || "";
    let userPhone = user?.phone || "";
    if (userPhone.startsWith("+91")) userPhone = userPhone.slice(3);

    const savedDraft = !user ? loadGuestCheckoutDraft() : null;

    setFormData((prev) => {
      const nextName = prev.name || userName || savedContact?.name || "";
      const nextEmail = prev.email || userEmail || savedContact?.email || "";
      const nextPhone = prev.phone || userPhone || savedContact?.phone || "";
      const nextAltPhone = prev.altPhone || savedContact?.altPhone || "";
      const nextCountryCode = prev.countryCode && prev.countryCode !== "IN" ? prev.countryCode : (savedContact?.countryCode || "IN");
      const nextAddress = prev.address || savedDraft?.address || "";
      const nextCity = prev.city || savedDraft?.city || "";
      const nextState = prev.state || savedDraft?.state || "";
      const nextPinCode = prev.pinCode || savedDraft?.pinCode || "";
      const nextCountry = prev.country && prev.country !== "IN" ? prev.country : (savedDraft?.country || "IN");
      const nextIsB2b = prev.isB2b || Boolean(savedDraft?.isB2b);
      const nextBusinessName = prev.businessName || savedDraft?.businessName || "";
      const nextCustomerGstin = prev.customerGstin || savedDraft?.customerGstin || "";

      if (
        nextName === prev.name &&
        nextEmail === prev.email &&
        nextPhone === prev.phone &&
        nextAltPhone === prev.altPhone &&
        nextAddress === prev.address &&
        nextCity === prev.city &&
        nextState === prev.state &&
        nextPinCode === prev.pinCode &&
        nextCountry === prev.country &&
        nextIsB2b === prev.isB2b &&
        nextBusinessName === prev.businessName &&
        nextCustomerGstin === prev.customerGstin
      ) {
        return prev;
      }

      return {
        ...prev,
        name: nextName,
        email: nextEmail,
        phone: nextPhone,
        altPhone: nextAltPhone,
        countryCode: nextCountryCode,
        address: nextAddress,
        city: nextCity,
        state: nextState,
        pinCode: nextPinCode,
        country: nextCountry,
        isB2b: nextIsB2b,
        businessName: nextBusinessName,
        customerGstin: nextCustomerGstin,
      };
    });
  }, [user]);

  // Pincode Auto-fill Logic
  const { data: pincodeData } = usePincodeLookup(
    formData.pinCode && formData.pinCode.length === 6 ? formData.pinCode : ""
  );

  useEffect(() => {
    if (pincodeData) {
      const rawCity = pincodeData.district || pincodeData.divisionName || pincodeData.regionName || "";
      const titleCaseCity = rawCity ? rawCity.toLowerCase().replace(/\b\w/g, (s: string) => s.toUpperCase()) : "";
      
      let mappedState = "";
      if (pincodeData.state) {
        mappedState = pincodeData.state.trim().toLowerCase().replace(/\b\w/g, (s: string) => s.toUpperCase());
      }

      setFormData(prev => ({
        ...prev,
        city: titleCaseCity,
        state: mappedState
      }));

      // Clear any errors on pinCode, city, state
      setFieldErrors(prev => {
        const next = { ...prev };
        delete next.city;
        delete next.state;
        delete next.pinCode;
        return next;
      });
    } else if (pincodeData === null && formData.pinCode.length === 6) {
      // 6-digit PIN code queried but not in DB
      setFormData(prev => ({
        ...prev,
        city: "",
        state: ""
      }));
      setFieldErrors(prev => ({
        ...prev,
        pinCode: "Please enter valid Indian PIN code"
      }));
    }
  }, [pincodeData]);

  // Clear city and state when user is editing pinCode and it is less than 6 digits
  useEffect(() => {
    if (formData.pinCode.length < 6 && (formData.city || formData.state)) {
      setFormData(prev => ({
        ...prev,
        city: "",
        state: ""
      }));
    }
  }, [formData.pinCode]);

  // Shipping & Payment Options
  const [paymentOption, setPaymentOption] = useState<PaymentMethodType>("payu");
  const [isTermsOpen, setIsTermsOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isRedirectingToGateway, setIsRedirectingToGateway] = useState(false);
  const [confirmedDisplayMethod, setConfirmedDisplayMethod] = useState<string | undefined>(undefined);
  const submitLockRef = useRef(false);
  const redirectFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [generatedOrderNumber, setGeneratedOrderNumber] = useState("12345678910");
  const [isCodAvailable, setIsCodAvailable] = useState(true);

  // If user switches to a shipping address where COD is unavailable, reset paymentOption away from "cod"
  // so COD handling fee and total payable immediately stay accurate.
  useEffect(() => {
    if (!isCodAvailable && paymentOption === "cod") {
      const fallbackGateway = (settings?.enabledGateways || ["payu", "ccavenue", "snapmint"])
        .find((g) => g !== "cod" && g !== "upi" && g !== "googlepay") || "payu";
      setPaymentOption(fallbackGateway as PaymentMethodType);
    }
  }, [isCodAvailable, paymentOption, settings?.enabledGateways]);

  useEffect(() => {
    setMounted(true);
    setGeneratedOrderNumber(`ORD-${Math.floor(1000000000 + Math.random() * 9000000000)}`);
    return () => {
      if (redirectFallbackTimerRef.current) clearTimeout(redirectFallbackTimerRef.current);
    };
  }, []);

  // Always snap viewport to top on checkout step transitions so mobile never lands at the footer when Step 2/3 height shrinks
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    const raf = window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [currentStep]);

  // Reset redirect lock if user navigates back to checkout from payment gateway via browser bfcache
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        if (redirectFallbackTimerRef.current) {
          clearTimeout(redirectFallbackTimerRef.current);
          redirectFallbackTimerRef.current = null;
        }
        submitLockRef.current = false;
        setIsRedirectingToGateway(false);
        setIsProcessing(false);

        const pending = loadPendingPaymentOrder();
        const pendingRef = pending?.orderNumber || pending?.gatewayOrderId || "";
        if (pendingRef) {
          void syncOrderPaymentStatus(pendingRef)
            .then((result) => {
              if (!result) return;
              if (result.isConfirmed) {
                clearPendingPaymentOrder();
                handleVerifiedSuccess(
                  result.orderNumber || pendingRef,
                  result.paymentMethod || pending?.paymentMethod
                );
              } else if (result.isNotInitiated || result.isCancelled || (!result.isPending && result.gatewayStatus === "failed")) {
                clearPendingPaymentOrder();
              } else if (result.isPending) {
                const resolvedNum = result.orderNumber || pendingRef;
                setGeneratedOrderNumber(resolvedNum);
                if (result.paymentMethod) setVerifiedGatewayMethod(result.paymentMethod);
                setRecoveredOrderId(resolvedNum);
                setVerificationPhase("verifying");
              }
            })
            .catch(() => {});
        }
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  // Initialize default address and address view mode when addresses are loaded
  useEffect(() => {
    if (user && effectiveAddresses.length > 0) {
      if (!selectedAddressId || !effectiveAddresses.some(a => (a.id || String((a as any)?._id || "")) === selectedAddressId)) {
        const defaultAddr = effectiveAddresses.find((a: IUserAddress) => a.isDefault) || effectiveAddresses[0];
        const defaultId = defaultAddr?.id || String((defaultAddr as any)?._id || "");
        if (defaultId) {
          setSelectedAddressId(defaultId);
        }
      }
      // If user has saved addresses and is NOT currently manually adding or editing, show saved addresses list
      if (!isManualNewAddress && !editingAddressId) {
        setShowAddressForm(false);
      }
    } else if (mounted && (!user || effectiveAddresses.length === 0)) {
      setShowAddressForm(true);
    }
  }, [user, effectiveAddresses, selectedAddressId, isManualNewAddress, editingAddressId, mounted]);

  // Sync formData with selected address so delivery summary and active calculations stay in sync
  useEffect(() => {
    if (selectedAddressId && effectiveAddresses.length > 0 && !showAddressForm) {
      const selected = effectiveAddresses.find(
        (a: IUserAddress) => (a.id || String((a as any)?._id || "")) === selectedAddressId
      );
      if (selected) {
        setFormData(prev => ({
          ...prev,
          address: selected.street || prev.address,
          city: selected.city || prev.city,
          state: selected.state || prev.state,
          pinCode: selected.pincode || prev.pinCode,
          country: selected.country || prev.country || "IN",
        }));
      }
    }
  }, [selectedAddressId, effectiveAddresses, showAddressForm]);

  // Handle successful payment redirect & resolve actual payment method badge non-blockingly
  const syncedSuccessOrderRef = useRef<string | null>(null);
  const emitPurchaseAnalyticsRef = useRef(emitPurchaseAnalytics);
  emitPurchaseAnalyticsRef.current = emitPurchaseAnalytics;

  useEffect(() => {
    if (!isSuccessParam) return;
    setVerificationPhase("confirmed");
    setCurrentStep(3);

    const storedSnap = orderIdParam ? loadConfirmedOrderSnapshot() : null;
    const hasMatchingSnap = Boolean(orderIdParam && storedSnap?.orderNumber === orderIdParam);
    if (orderIdParam && hasMatchingSnap && storedSnap) {
      emitPurchaseAnalyticsRef.current(orderIdParam, storedSnap);
    }

    clearCart();
    clearPendingPaymentOrder();
    clearGuestCheckoutDraft();
    try {
      localStorage.removeItem("s4r_checkout_coupon");
      sessionStorage.removeItem("s4r_tracked_begin_checkout");
    } catch {}

    if (orderIdParam && !isOrderCompleted && syncedSuccessOrderRef.current !== orderIdParam) {
      syncedSuccessOrderRef.current = orderIdParam;
      let active = true;
      syncOrderPaymentStatus(orderIdParam)
        .then((res) => {
          if (!active || !res) return;
          if (res.paymentMethod) {
            setConfirmedDisplayMethod(res.paymentMethod);
            setPaymentOption(res.paymentMethod as PaymentMethodType);
          }
          // Fallback for gateway redirects (PayU/CCAvenue/Snapmint) when sessionStorage snapshot is absent
          if (!hasMatchingSnap && res.isConfirmed && res.orderSummary) {
            const summary = res.orderSummary;
            emitPurchaseAnalyticsRef.current(orderIdParam, {
              orderNumber: summary.orderNumber || orderIdParam,
              items: (summary.items || []).map((it) => ({
                id: it.id || it.sku || "",
                sku: it.sku || undefined,
                name: it.name || "Product",
                price: Number(it.price || 0),
                quantity: Math.max(1, Number(it.quantity) || 1),
              })),
              shippingAddress: {
                name: "",
                street: "",
                city: "",
                state: "",
                pincode: "",
                phone: "",
              },
              pricing: {
                subtotal: Number(summary.pricing?.total ?? 0),
                shippingCost: Number(summary.pricing?.shipping ?? 0),
                discount: 0,
                tax: Number(summary.pricing?.tax ?? 0),
                total: Number(summary.pricing?.total ?? 0),
                ...(summary.pricing?.couponCode ? { couponCode: summary.pricing.couponCode } : {}),
              } as any,
              paymentMethod: (res.paymentMethod || "online").toUpperCase(),
              createdAt: Date.now(),
            });
          }
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }
  }, [isSuccessParam, orderIdParam, isOrderCompleted, clearCart]);

  const handleVerifiedSuccess = React.useCallback(
    (confirmedOrderNumber: string, confirmedMethod?: string) => {
      setVerificationPhase("confirmed");
      setIsOrderCompleted(true);
      setGeneratedOrderNumber(confirmedOrderNumber);
      if (confirmedMethod) {
        setConfirmedDisplayMethod(confirmedMethod);
        setPaymentOption(confirmedMethod as PaymentMethodType);
      }
      setCurrentStep(3);
      const effectiveGuestToken =
        guestTokenParam ||
        confirmedGuestToken ||
        loadPendingPaymentOrder()?.guestOrderToken ||
        "";
      if (effectiveGuestToken) {
        setConfirmedGuestToken(effectiveGuestToken);
      }
      const snapshot = buildAndSaveConfirmedOrderRef.current
        ? buildAndSaveConfirmedOrderRef.current(
            confirmedOrderNumber,
            confirmedMethod,
            effectiveGuestToken || undefined
          )
        : undefined;
      emitPurchaseAnalytics(confirmedOrderNumber, snapshot);
      clearCart();
      clearPendingPaymentOrder();
      clearGuestCheckoutDraft();
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem("s4r_checkout_coupon");
        } catch {}
        const guestSuffix = effectiveGuestToken
          ? `&guestToken=${encodeURIComponent(effectiveGuestToken)}`
          : "";
        window.history.replaceState(
          null,
          "",
          `/checkout?success=true&orderId=${encodeURIComponent(confirmedOrderNumber)}${guestSuffix}`
        );
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [clearCart, guestTokenParam, confirmedGuestToken]
  );

  // Crash / battery-off / tab-kill recovery: if user reopens /checkout without gateway callback query params,
  // check for a recent in-flight payment in persistent storage before rendering checkout again (prevents double charge).
  useEffect(() => {
    if (isSuccessParam || isVerifyingParam || isPendingUrlParam || hasPaymentIssue || orderIdParam || isOrderCompleted) {
      setIsRecoveryCheckDone(true);
      return;
    }

    const pending = loadPendingPaymentOrder();
    if (!pending) {
      setIsRecoveryCheckDone(true);
      return;
    }

    const pendingRef = pending.orderNumber || pending.gatewayOrderId || "";
    if (!pendingRef) {
      clearPendingPaymentOrder();
      setIsRecoveryCheckDone(true);
      return;
    }

    setGeneratedOrderNumber(pendingRef);
    if (pending.paymentMethod) {
      setVerifiedGatewayMethod(pending.paymentMethod);
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setIsNetworkWeakOrOffline(true);
      setRecoveredOrderId(pendingRef);
      setVerificationPhase("verifying");
      setIsRecoveryCheckDone(true);
      return;
    }

    let cancelled = false;
    setIsRecoveringPendingOrder(true);

    (async () => {
      try {
        const result = await syncOrderPaymentStatus(pendingRef);
        if (cancelled) return;

        if (result?.isConfirmed) {
          clearPendingPaymentOrder();
          toast.success(
            result.message ||
              `Previous payment (#${result.orderNumber || pendingRef}) was confirmed by your bank!`
          );
          handleVerifiedSuccess(
            result.orderNumber || pendingRef,
            result.paymentMethod || pending.paymentMethod
          );
          return;
        }

        // User backed out / closed gateway before initiating any transaction: clear silently with zero panic banners
        if (result?.isNotInitiated || result?.gatewayStatus === "not_initiated") {
          clearPendingPaymentOrder();
          return;
        }

        if (result?.isCancelled) {
          clearPendingPaymentOrder();
          setResolvedFailureReason(result.failureReason);
          setGeneratedOrderNumber(result.orderNumber || pendingRef);
          setVerificationPhase("cancelled");
          setCurrentStep(2);
          return;
        }

        if (result?.gatewayStatus === "failed" && !result?.isPending) {
          clearPendingPaymentOrder();
          setResolvedFailureReason(result.failureReason);
          setGeneratedOrderNumber(result.orderNumber || pendingRef);
          setVerificationPhase("failed");
          setCurrentStep(2);
          return;
        }

        if (result?.isPending) {
          const resolvedNum = result.orderNumber || pendingRef;
          setGeneratedOrderNumber(resolvedNum);
          if (result.paymentMethod) {
            setVerifiedGatewayMethod(result.paymentMethod);
          }
          setRecoveredOrderId(resolvedNum);
          setVerificationPhase("verifying");
          if (typeof window !== "undefined") {
            window.history.replaceState(
              null,
              "",
              `/checkout?verifying=true&orderId=${encodeURIComponent(resolvedNum)}`
            );
          }
          toast.info(`Resuming verification for pending order #${resolvedNum}.`);
          return;
        }

        clearPendingPaymentOrder();
      } catch (err: any) {
        if (cancelled) return;
        const status = err?.response?.status;
        if (typeof status === "number" && status >= 400 && status < 500) {
          clearPendingPaymentOrder();
        } else {
          // Network/timeout right after phone reboot -> hold verification screen & wait for reconnect
          setIsNetworkWeakOrOffline(true);
          setRecoveredOrderId(pendingRef);
          setVerificationPhase("verifying");
        }
      } finally {
        if (!cancelled) {
          setIsRecoveringPendingOrder(false);
          setIsRecoveryCheckDone(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isSuccessParam, isVerifyingParam, isPendingUrlParam, hasPaymentIssue, orderIdParam, isOrderCompleted, handleVerifiedSuccess]);

  // If a payment callback URL landed inside the managed gateway popup window, broadcast result to parent tab & auto-close
  useEffect(() => {
    if (typeof window === "undefined") return;
    const statusFromUrl = isSuccessParam
      ? "success"
      : isCancelledParam
      ? "cancelled"
      : isFailedParam
      ? "failed"
      : isPendingUrlParam
      ? "pending"
      : isVerifyingParam
      ? "verifying"
      : null;

    if (!statusFromUrl) return;
    publishPaymentWindowResult({
      status: statusFromUrl,
      orderId: orderIdParam || undefined,
      guestToken: guestTokenParam || undefined,
    });
    if (isManagedGatewayWindow()) {
      const closeTimer = setTimeout(() => {
        try {
          window.close();
        } catch {
          // Browser blocked auto-close; popup still renders the normal checkout status view cleanly
        }
      }, 250);
      return () => clearTimeout(closeTimer);
    }
  }, [isSuccessParam, isCancelledParam, isFailedParam, isPendingUrlParam, isVerifyingParam, orderIdParam, guestTokenParam]);

  // Control Tower lifecycle while a managed gateway popup window is open (PayU / CCAvenue / Snapmint)
  useEffect(() => {
    if (verificationPhase !== "gateway_window" || !activeGatewayWindowOrderId) {
      setGatewayWindowElapsedSec(0);
      return;
    }

    let cancelled = false;
    let inFlight = false;
    setGatewayWindowElapsedSec(0);

    const closePopupSafely = () => {
      try {
        if (gatewayWindowRef.current && !gatewayWindowRef.current.closed) {
          gatewayWindowRef.current.close();
        }
      } catch {
        // Ignore cross-origin close restrictions
      }
      gatewayWindowRef.current = null;
      setActiveGatewaySession(null);
    };

    const promoteToVerifying = (targetOrderId?: string) => {
      if (cancelled) return;
      const resolvedId = targetOrderId || activeGatewayWindowOrderId;
      closePopupSafely();
      setActiveGatewayWindowOrderId(null);
      setGeneratedOrderNumber(resolvedId);
      setRecoveredOrderId(resolvedId);
      setVerificationPhase("verifying");
      if (typeof window !== "undefined") {
        const guestSuffix = guestTokenParam ? `&guestToken=${encodeURIComponent(guestTokenParam)}` : "";
        window.history.replaceState(
          null,
          "",
          `/checkout?verifying=true&orderId=${encodeURIComponent(resolvedId)}${guestSuffix}`
        );
      }
    };

    const pollOnce = async (manual = false) => {
      if (cancelled || inFlight) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setIsNetworkWeakOrOffline(true);
        return;
      }
      inFlight = true;
      if (manual) setIsCheckingWindowNow(true);
      try {
        const result = await syncOrderPaymentStatus(activeGatewayWindowOrderId);
        if (cancelled) return;
        setIsNetworkWeakOrOffline(false);
        if (result?.paymentMethod) setVerifiedGatewayMethod(result.paymentMethod);

        if (result?.isConfirmed) {
          closePopupSafely();
          clearPendingPaymentOrder();
          setActiveGatewayWindowOrderId(null);
          toast.success(result.message || "Payment verified with bank! Your order is confirmed.");
          handleVerifiedSuccess(result.orderNumber || activeGatewayWindowOrderId, result.paymentMethod);
          return;
        }
        if (result?.isCancelled) {
          closePopupSafely();
          clearPendingPaymentOrder();
          setActiveGatewayWindowOrderId(null);
          setResolvedFailureReason(result.failureReason);
          setVerificationPhase("cancelled");
          setCurrentStep(2);
          return;
        }
        if (result?.gatewayStatus === "failed" && !result?.isPending) {
          closePopupSafely();
          clearPendingPaymentOrder();
          setActiveGatewayWindowOrderId(null);
          setResolvedFailureReason(result.failureReason);
          setVerificationPhase("failed");
          setCurrentStep(2);
          return;
        }
        if (manual && (result?.isNotInitiated || result?.isPending)) {
          toast.info("Waiting for payment completion in the gateway window...");
        }
      } catch {
        if (!cancelled) setIsNetworkWeakOrOffline(true);
      } finally {
        inFlight = false;
        if (manual && !cancelled) setIsCheckingWindowNow(false);
      }
    };

    const unsubscribe = subscribePaymentWindowResult((msg) => {
      if (cancelled) return;
      if (msg.isExchangeFee) return;
      if (msg.orderId && activeGatewayWindowOrderId && msg.orderId !== activeGatewayWindowOrderId) {
        // Still allow if gateway txnid vs orderNumber differs, by running live sync
      }
      if (msg.status === "success" || msg.status === "verifying" || msg.status === "pending") {
        promoteToVerifying(msg.orderId || activeGatewayWindowOrderId);
      } else if (msg.status === "cancelled" || msg.status === "failed") {
        promoteToVerifying(msg.orderId || activeGatewayWindowOrderId);
      }
    });

    const maxWindowWaitSec = 300;
    let elapsedSec = 0;
    const elapsedTimer = setInterval(() => {
      if (cancelled) return;
      elapsedSec++;
      setGatewayWindowElapsedSec(elapsedSec);
      if (elapsedSec >= maxWindowWaitSec || (gatewayWindowRef.current && gatewayWindowRef.current.closed)) {
        promoteToVerifying(activeGatewayWindowOrderId);
      }
    }, 1000);

    let pollInterval: ReturnType<typeof setInterval> | null = null;
    const graceTimer = setTimeout(() => {
      if (cancelled) return;
      void pollOnce(false);
      pollInterval = setInterval(() => {
        void pollOnce(false);
      }, 4000);
    }, 4000);

    const handleOnlineOrFocus = () => {
      if (!cancelled && typeof navigator !== "undefined" && navigator.onLine !== false) {
        setIsNetworkWeakOrOffline(false);
        void pollOnce(false);
      }
    };
    const handleOffline = () => {
      if (!cancelled) setIsNetworkWeakOrOffline(true);
    };

    manualVerifyTriggerRef.current = () => {
      void pollOnce(true);
    };

    window.addEventListener("online", handleOnlineOrFocus);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleOnlineOrFocus);

    return () => {
      cancelled = true;
      manualVerifyTriggerRef.current = null;
      unsubscribe();
      clearInterval(elapsedTimer);
      clearTimeout(graceTimer);
      if (pollInterval) clearInterval(pollInterval);
      window.removeEventListener("online", handleOnlineOrFocus);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleOnlineOrFocus);
    };
  }, [verificationPhase, activeGatewayWindowOrderId, guestTokenParam, handleVerifiedSuccess]);

  // Automatic progressive-backoff polling when returning from gateway with ?verifying=true&orderId=... or crash recovery
  useEffect(() => {
    if (!activeIsVerifyingParam && !recoveredOrderId) {
      return;
    }
    if (!activeVerifyOrderId) {
      setVerificationPhase("failed");
      setCurrentStep(2);
      return;
    }

    let cancelled = false;
    let pollTimeout: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let currentAttempt = 0;
    let networkRetryCount = 0;
    let lastCheckedAt = 0;
    const maxAttempts = PAYMENT_VERIFY_RETRY_DELAYS_MS.length + 1;
    const maxNetworkRetries = 12;

    setVerificationPhase("verifying");
    setVerificationAttempt(1);
    setIsNetworkWeakOrOffline(typeof navigator !== "undefined" ? navigator.onLine === false : false);

    const scheduleNextCheck = (attemptNumber: number) => {
      if (cancelled || attemptNumber >= maxAttempts) return;
      const delayMs =
        PAYMENT_VERIFY_RETRY_DELAYS_MS[attemptNumber - 1] ??
        PAYMENT_VERIFY_RETRY_DELAYS_MS[PAYMENT_VERIFY_RETRY_DELAYS_MS.length - 1];
      if (pollTimeout) clearTimeout(pollTimeout);
      pollTimeout = setTimeout(() => {
        void runVerificationAttempt(attemptNumber + 1);
      }, delayMs);
    };

    const scheduleOfflineReconnectRetry = () => {
      if (cancelled) return;
      if (pollTimeout) clearTimeout(pollTimeout);
      // If browser explicitly knows it is offline, wait for `online` event (plus a gentle 10s heartbeat);
      // otherwise use the responsive progressive delay so transient glitches recover in 1.5s.
      const onlineDelay =
        PAYMENT_VERIFY_RETRY_DELAYS_MS[currentAttempt] ??
        PAYMENT_VERIFY_RETRY_DELAYS_MS[PAYMENT_VERIFY_RETRY_DELAYS_MS.length - 1];
      const waitMs =
        typeof navigator !== "undefined" && navigator.onLine === false ? 10000 : onlineDelay;
      pollTimeout = setTimeout(() => {
        void runVerificationAttempt(Math.max(1, currentAttempt));
      }, waitMs);
    };

    const runVerificationAttempt = async (requestedAttempt?: number) => {
      if (cancelled || inFlight) return;
      if (pollTimeout) {
        clearTimeout(pollTimeout);
        pollTimeout = null;
      }

      const nextAttempt = requestedAttempt ?? Math.min(currentAttempt + 1, maxAttempts);
      inFlight = true;
      lastCheckedAt = Date.now();
      setIsCheckingVerificationNow(true);
      let hadNetworkFailure = false;

      try {
        const result = await syncOrderPaymentStatus(activeVerifyOrderId);
        if (cancelled) return;
        currentAttempt = nextAttempt;
        networkRetryCount = 0;
        setVerificationAttempt(nextAttempt);
        setIsNetworkWeakOrOffline(false);

        if (result?.paymentMethod) {
          setVerifiedGatewayMethod(result.paymentMethod);
        }

        if (result?.isConfirmed) {
          clearPendingPaymentOrder();
          toast.success(result.message || "Payment verified with bank! Your order is confirmed.");
          handleVerifiedSuccess(result.orderNumber || activeVerifyOrderId, result.paymentMethod);
          return;
        }

        if (result?.isNotInitiated || result?.gatewayStatus === "not_initiated") {
          clearPendingPaymentOrder();
          setDismissedUrlSignature(urlNoticeSignature);
          setRecoveredOrderId(null);
          setVerificationPhase("idle");
          setCurrentStep(2);
          if (typeof window !== "undefined") {
            window.history.replaceState(null, "", "/checkout");
          }
          toast.info("No payment was attempted at the gateway. You can choose any payment method below.");
          return;
        }

        if (result?.isCancelled) {
          clearPendingPaymentOrder();
          setVerificationPhase("cancelled");
          setCurrentStep(2);
          if (typeof window !== "undefined") {
            window.history.replaceState(
              null,
              "",
              `/checkout?cancelled=true&orderId=${encodeURIComponent(result.orderNumber || activeVerifyOrderId)}`
            );
          }
          return;
        }

        if (result?.gatewayStatus === "failed" && !result?.isPending) {
          clearPendingPaymentOrder();
          setResolvedFailureReason(result.failureReason);
          setVerificationPhase("failed");
          setCurrentStep(2);
          if (typeof window !== "undefined") {
            window.history.replaceState(
              null,
              "",
              `/checkout?failed=true&orderId=${encodeURIComponent(result.orderNumber || activeVerifyOrderId)}`
            );
          }
          return;
        }
      } catch {
        // Transient network/slow-internet glitch: preserve remaining bank retry budget up to maxNetworkRetries
        hadNetworkFailure = true;
        networkRetryCount++;
        if (!cancelled) {
          setIsNetworkWeakOrOffline(true);
        }
      } finally {
        inFlight = false;
        if (!cancelled) {
          setIsCheckingVerificationNow(false);
        }
      }

      if (cancelled) return;

      if (hadNetworkFailure && networkRetryCount <= maxNetworkRetries) {
        scheduleOfflineReconnectRetry();
        return;
      }

      if (hadNetworkFailure) {
        currentAttempt = maxAttempts;
      }

      if (currentAttempt < maxAttempts) {
        scheduleNextCheck(currentAttempt);
      } else {
        // Clear persistent pending recovery key so reopening /checkout later never loops indefinitely
        clearPendingPaymentOrder();
        setGeneratedOrderNumber(activeVerifyOrderId);
        setRecoveredOrderId(null);
        setPendingStatusNote(null);
        setVerificationPhase("pending_timeout");
        setCurrentStep(2);
        if (typeof window !== "undefined") {
          const guestSuffix = guestTokenParam ? `&guestToken=${encodeURIComponent(guestTokenParam)}` : "";
          window.history.replaceState(
            null,
            "",
            `/checkout?pending=true&orderId=${encodeURIComponent(activeVerifyOrderId)}${guestSuffix}`
          );
        }
      }
    };

    const handleResumeCheck = (event?: Event) => {
      if (cancelled || inFlight) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setIsNetworkWeakOrOffline(true);
        return;
      }
      setIsNetworkWeakOrOffline(false);
      // Explicit browser reconnect (`online`) bypasses throttle so recovery feels instant
      if (event?.type !== "online" && Date.now() - lastCheckedAt < 1200) return;
      void runVerificationAttempt();
    };

    const handleOffline = () => {
      if (!cancelled) setIsNetworkWeakOrOffline(true);
    };

    manualVerifyTriggerRef.current = () => {
      if (cancelled || inFlight) return;
      void runVerificationAttempt();
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleResumeCheck);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleResumeCheck);
      window.addEventListener("online", handleResumeCheck);
      window.addEventListener("offline", handleOffline);
    }

    void runVerificationAttempt(1);

    return () => {
      cancelled = true;
      manualVerifyTriggerRef.current = null;
      if (pollTimeout) clearTimeout(pollTimeout);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleResumeCheck);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleResumeCheck);
        window.removeEventListener("online", handleResumeCheck);
        window.removeEventListener("offline", handleOffline);
      }
    };
  }, [activeIsVerifyingParam, recoveredOrderId, activeVerifyOrderId, handleVerifiedSuccess, guestTokenParam, urlNoticeSignature]);

  // Handle failed or cancelled payment redirect
  useEffect(() => {
    if (hasPaymentIssue || activeIsPendingUrlParam) {
      clearPendingPaymentOrder();
      if (hasPaymentIssue && !activeOrderIdParam) {
        toast.info(activeIsCancelledParam ? "Payment cancelled. Your items are still safely in your cart." : "Payment session ended. Your items are still safely in your cart.");
      }
      setCurrentStep(2);
    }
  }, [hasPaymentIssue, activeIsCancelledParam, activeIsPendingUrlParam, activeOrderIdParam]);

  // If orderId is provided in URL, update generatedOrderNumber
  useEffect(() => {
    if (activeOrderIdParam) {
      setGeneratedOrderNumber(activeOrderIdParam);
    }
  }, [activeOrderIdParam]);

  const pendingDisplayOrderRef = activeOrderIdParam || recoveredOrderId || generatedOrderNumber || "";
  const isDedicatedPendingView =
    (verificationPhase === "pending_timeout" || activeIsPendingUrlParam) &&
    !isRecoveringPendingOrder &&
    verificationPhase !== "verifying" &&
    currentStep !== 3;

  const applyPendingResolution = React.useCallback(
    (result: Awaited<ReturnType<typeof syncOrderPaymentStatus>> | undefined, refToCheck: string, isManual: boolean) => {
      if (!result) return false;
      if (result.paymentMethod) {
        setVerifiedGatewayMethod(result.paymentMethod);
      }
      if (result.isConfirmed) {
        clearPendingPaymentOrder();
        toast.success(result.message || "Payment verified with bank! Your order is confirmed.");
        handleVerifiedSuccess(result.orderNumber || refToCheck, result.paymentMethod);
        return true;
      }
      if (result.isNotInitiated || result.gatewayStatus === "not_initiated") {
        toast.info("No payment was made for this order. You can choose a payment method below.");
        handleDismissPaymentNotice();
        setCurrentStep(2);
        return true;
      }
      if (result.isCancelled) {
        clearPendingPaymentOrder();
        setResolvedFailureReason(result.failureReason);
        setGeneratedOrderNumber(result.orderNumber || refToCheck);
        setVerificationPhase("cancelled");
        setCurrentStep(2);
        if (typeof window !== "undefined") {
          window.history.replaceState(
            null,
            "",
            `/checkout?cancelled=true&orderId=${encodeURIComponent(result.orderNumber || refToCheck)}`
          );
        }
        toast.info("Payment was not completed at the gateway. No money was captured.");
        return true;
      }
      if (result.gatewayStatus === "failed" && !result.isPending) {
        clearPendingPaymentOrder();
        setResolvedFailureReason(result.failureReason);
        setGeneratedOrderNumber(result.orderNumber || refToCheck);
        setVerificationPhase("failed");
        setCurrentStep(2);
        if (typeof window !== "undefined") {
          window.history.replaceState(
            null,
            "",
            `/checkout?failed=true&orderId=${encodeURIComponent(result.orderNumber || refToCheck)}`
          );
        }
        return true;
      }
      if (isManual) {
        const msg =
          result.message ||
          "Bank is still processing confirmation. You can safely close this page — we'll email you once it clears.";
        setPendingStatusNote(msg);
        toast.info("Still awaiting confirmation from your bank.");
      }
      return false;
    },
    [handleDismissPaymentNotice, handleVerifiedSuccess]
  );

  // Silent reconnect / visibility sync while viewing the dedicated pending confirmation screen
  useEffect(() => {
    if (!isDedicatedPendingView || !pendingDisplayOrderRef) return;
    let cancelled = false;
    let inFlight = false;
    let lastCheckedAt = 0;

    const handleReconnectCheck = async () => {
      if (cancelled || inFlight) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (Date.now() - lastCheckedAt < 1200) return;

      inFlight = true;
      lastCheckedAt = Date.now();
      try {
        const result = await syncOrderPaymentStatus(pendingDisplayOrderRef);
        if (!cancelled) {
          applyPendingResolution(result, pendingDisplayOrderRef, false);
        }
      } catch {
        // Non-fatal: webhook and scheduled reconciliation continue server-side
      } finally {
        inFlight = false;
      }
    };

    window.addEventListener("focus", handleReconnectCheck);
    window.addEventListener("online", handleReconnectCheck);
    document.addEventListener("visibilitychange", handleReconnectCheck);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", handleReconnectCheck);
      window.removeEventListener("online", handleReconnectCheck);
      document.removeEventListener("visibilitychange", handleReconnectCheck);
    };
  }, [isDedicatedPendingView, pendingDisplayOrderRef, applyPendingResolution]);

  const handleCheckPendingTimeoutNow = React.useCallback(async () => {
    if (!pendingDisplayOrderRef || isCheckingPendingStatus) {
      if (!pendingDisplayOrderRef) {
        toast.error("No active order reference found to check status.");
      }
      return;
    }
    try {
      setIsCheckingPendingStatus(true);
      const result = await syncOrderPaymentStatus(pendingDisplayOrderRef);
      applyPendingResolution(result, pendingDisplayOrderRef, true);
    } catch (err: any) {
      const errMsg = err?.response?.data?.error || "Could not reach bank status right now. Please try again.";
      toast.error(errMsg);
      reportCheckoutClientError({
        step: "verify_payment",
        orderNumber: pendingDisplayOrderRef,
        errorMessage: errMsg,
        statusCode: err?.response?.status,
      });
    } finally {
      setIsCheckingPendingStatus(false);
    }
  }, [pendingDisplayOrderRef, isCheckingPendingStatus, applyPendingResolution]);

  // Redirect to cart ONLY if mounted, cart storage has loaded, recovery check has completed (or URL carries callback context),
  // cart is truly empty, and checkout is not verifying/completed/reconciling.
  useEffect(() => {
    const hasCallbackContext =
      isSuccessParam ||
      activeIsVerifyingParam ||
      activeIsPendingUrlParam ||
      hasPaymentIssue ||
      Boolean(activeOrderIdParam) ||
      Boolean(recoveredOrderId);

    const isVerifyingActive =
      activeIsVerifyingParam ||
      activeIsPendingUrlParam ||
      Boolean(recoveredOrderId) ||
      verificationPhase === "verifying" ||
      verificationPhase === "pending_timeout" ||
      verificationPhase === "confirmed";
    const isReconcilingIssue =
      (hasPaymentIssue || verificationPhase === "failed" || verificationPhase === "cancelled") &&
      Boolean(activeOrderIdParam || recoveredOrderId);

    if (
      mounted &&
      isLoaded &&
      (hasCallbackContext || isRecoveryCheckDone) &&
      items.length === 0 &&
      currentStep !== 3 &&
      !isSuccessParam &&
      !isOrderCompleted &&
      !isVerifyingActive &&
      !isReconcilingIssue
    ) {
      router.push("/cart");
    }
  }, [
    mounted,
    isLoaded,
    items.length,
    currentStep,
    isSuccessParam,
    isOrderCompleted,
    activeIsVerifyingParam,
    activeIsPendingUrlParam,
    verificationPhase,
    hasPaymentIssue,
    activeOrderIdParam,
    recoveredOrderId,
    isRecoveryCheckDone,
    router,
  ]);

  const cartWeightKg = items.reduce((total, item) => {
    const itemWeight = item.product?.weight || 0.5; // fallback 0.5kg
    return total + itemWeight * item.quantity;
  }, 0);

  const freeThreshold = settings?.freeShippingThreshold != null ? Number(settings.freeShippingThreshold) : 0;
  const baseShippingFee = settings?.shippingCost != null ? Number(settings.shippingCost) : 0;
  const couponDiscount = appliedCoupon ? appliedCoupon.discountAmount : 0;
  const isGstExclusive = settings?.gstPricingMode === "exclusive";
  const defaultTaxRate = typeof settings?.taxRate === "number" ? settings.taxRate : 18;

  const {
    shippingCost,
    qualifiesForFreeShipping,
    hasHeavyItemSurcharge,
    taxAmount: estimatedTax,
    taxRateLabel,
    codHandlingFee,
    codHandlingFeePreview,
    totalAmount: total,
  } = React.useMemo(() => {
    const pricingItems = items.map((item) => {
      const p: any = item.product || {};
      const { unitPrice: itemPrice } = resolveLiveItemPrices(item);
      const rawCost =
        p.shippingFee ??
        p.shippingCost ??
        p.attributes?.ship_cost ??
        (p.attributes instanceof Map ? p.attributes.get("ship_cost") : 0);
      return {
        lineTotal: itemPrice * item.quantity,
        quantity: item.quantity,
        taxClassName: p.taxClassName,
        isFreeShipping: Boolean(p.isFreeShipping || (item as any).isFreeShipping),
        shippingFee: Number(rawCost) || 0,
      };
    });

    return calculateCheckoutPricing({
      items: pricingItems,
      couponDiscount,
      gstPricingMode: isGstExclusive ? "exclusive" : "inclusive",
      defaultTaxRate,
      baseShippingFee,
      freeShippingThreshold: freeThreshold,
      isCod: paymentOption === "cod",
      codHandlingFeeEnabled: settings?.codHandlingFeeEnabled !== false,
      codHandlingFeeThreshold: settings?.codHandlingFeeThreshold ?? 5000,
      codHandlingFeeTier1Amount: settings?.codHandlingFeeTier1Amount ?? 100,
      codHandlingFeeTier2Amount: settings?.codHandlingFeeTier2Amount ?? 200,
    });
  }, [
    items,
    couponDiscount,
    isGstExclusive,
    defaultTaxRate,
    baseShippingFee,
    freeThreshold,
    paymentOption,
    settings?.codHandlingFeeEnabled,
    settings?.codHandlingFeeThreshold,
    settings?.codHandlingFeeTier1Amount,
    settings?.codHandlingFeeTier2Amount,
  ]);

  const isCodWithAdvance = paymentOption === "cod" && Boolean(settings?.codPartialPaymentEnabled) && (settings?.codPartialPaymentValue || 0) > 0;
  const codAdvanceValue = Number(settings?.codPartialPaymentValue) || 10;
  const advanceAmount = isCodWithAdvance
    ? (settings?.codPartialPaymentType === "fixed" ? Math.min(codAdvanceValue, total) : Math.round((total * codAdvanceValue) / 100))
    : 0;

  const buildAndSaveConfirmedOrder = React.useCallback(
    (orderNum: string, method?: string, guestOrderToken?: string): ConfirmedOrderSnapshot => {
      const selectedAddr = effectiveAddresses.find(
        (a) => (a.id || String((a as any)?._id || "")) === selectedAddressId
      );
      const resolvedName = formData.name?.trim() || (selectedAddr as any)?.name?.trim() || user?.name || "Valued Customer";
      const resolvedStreet = formData.address?.trim() || selectedAddr?.street?.trim() || "";
      const resolvedCity = formData.city?.trim() || selectedAddr?.city?.trim() || "";
      const resolvedState = formData.state?.trim() || selectedAddr?.state?.trim() || "";
      const resolvedPincode = formData.pinCode?.trim() || selectedAddr?.pincode?.trim() || "";
      const resolvedPhone = formData.phone?.trim() || (selectedAddr as any)?.phone?.trim() || user?.phone || "";

      const snapshotItems = items.map((item) => {
        const liveProd =
          liveProductMap.get(String(item.productId)) ||
          (item.product?.sku ? liveProductMap.get(String(item.product.sku)) : undefined) ||
          (item.sku ? liveProductMap.get(String(item.sku)) : undefined) ||
          (item.variantId ? liveProductMap.get(String(item.variantId)) : undefined);
        const normVar = item.variantId ? String(item.variantId).trim().toLowerCase() : "";
        const matchedVar = normVar
          ? liveProd?.variants?.find(
              (v: any) =>
                String(v.id || "").trim().toLowerCase() === normVar ||
                String(v.sku || "").trim().toLowerCase() === normVar
            )
          : undefined;
        const catalogSku = resolveCatalogContentId({
          sku: matchedVar?.sku || item.sku,
          variantId: item.variantId,
          productSku: liveProd?.sku || item.product?.sku,
          productId: item.productId,
          selectedColor: (item.product as any)?.selectedColor,
          selectedSize: (item.product as any)?.selectedSize,
        });
        const liveVarImg =
          matchedVar?.imageUrl ||
          matchedVar?.images?.[0]?.url ||
          (() => {
            const selCol = String((item.product as any)?.selectedColor || "").trim().toLowerCase();
            if (!selCol || !liveProd?.colorImages) return undefined;
            const cMap =
              liveProd.colorImages instanceof Map
                ? Object.fromEntries(liveProd.colorImages)
                : liveProd.colorImages;
            const matchKey = Object.keys(cMap).find((k) => k.trim().toLowerCase() === selCol);
            return matchKey ? cMap[matchKey] : undefined;
          })();
        const imgItem = liveVarImg
          ? { ...item, image: liveVarImg }
          : liveProd
            ? {
                ...item,
                product: {
                  ...(item.product || {}),
                  variants: liveProd.variants || (item.product as any)?.variants,
                  colorImages: liveProd.colorImages || (item.product as any)?.colorImages,
                },
              }
            : item;
        return {
          id: item.productId,
          sku: catalogSku || undefined,
          name: item.product?.name || "Product",
          price: resolveLiveItemPrices(item).unitPrice,
          quantity: item.quantity,
          image: getCartItemImage(imgItem),
          selectedColor: (item.product as any)?.selectedColor,
          selectedSize: (item.product as any)?.selectedSize,
        };
      });

      const snapshot: ConfirmedOrderSnapshot = {
        orderNumber: orderNum,
        items: snapshotItems,
        shippingAddress: {
          name: resolvedName,
          street: resolvedStreet,
          city: resolvedCity,
          state: resolvedState,
          pincode: resolvedPincode,
          phone: resolvedPhone,
          country: formData.country || selectedAddr?.country || "India",
        },
        pricing: {
          subtotal,
          shippingCost,
          discount: couponDiscount,
          ...(codHandlingFee > 0 ? { codHandlingFee } : {}),
          ...(isGstExclusive && estimatedTax > 0 ? { tax: estimatedTax, isGstExclusive: true, taxRateLabel } : {}),
          total,
        },
        paymentMethod: (method || confirmedDisplayMethod || paymentOption || "online").toUpperCase(),
        ...(guestOrderToken ? { guestOrderToken } : {}),
        createdAt: Date.now(),
      };

      setConfirmedOrder(snapshot);
      saveConfirmedOrderSnapshot(snapshot);
      return snapshot;
    },
    [effectiveAddresses, selectedAddressId, formData, user, items, liveProductMap, subtotal, shippingCost, couponDiscount, codHandlingFee, estimatedTax, isGstExclusive, taxRateLabel, total, confirmedDisplayMethod, paymentOption]
  );

  useEffect(() => {
    buildAndSaveConfirmedOrderRef.current = buildAndSaveConfirmedOrder;
  }, [buildAndSaveConfirmedOrder]);

  if (!mounted) {
    return (
      <div className="w-full min-h-screen bg-white flex flex-col font-sans">
        <TopBanner message="Helmets, jackets, gloves: 100% genuine, EMI and COD available." />
        <div className="bg-[#161616] border-b border-[#2a2a2a]">
          <Navbar logoText="Store4Riders" theme="dark-solid" />
        </div>
        <div className="max-w-[1400px] w-full mx-auto px-4 py-16 animate-pulse">
          <div className="h-12 w-64 bg-neutral-100 rounded mb-8" />
        </div>
      </div>
    );
  }

  const handleApplyCoupon = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user) {
      toast.error("Please sign in or create an account to apply promo coupons");
      return;
    }
    if (!couponInput.trim()) {
      toast.error("Please enter a coupon code");
      return;
    }

    const itemsPayload = items.map((it) => ({
      productId: it.productId,
      variantId: it.variantId || null,
      quantity: it.quantity,
    }));

    try {
      const res = await validateCouponMutation.mutateAsync({
        code: couponInput.trim(),
        items: itemsPayload,
        cartTotal: subtotal,
      });

      setAppliedCoupon({
        code: res.code,
        discountAmount: res.discountAmount,
      });
      localStorage.setItem("s4r_checkout_coupon", JSON.stringify({ code: res.code, discountAmount: res.discountAmount }));
      toast.success(res.message || `Coupon "${res.code}" applied!`);
      setCouponInput("");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Invalid or ineligible coupon code");
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    localStorage.removeItem("s4r_checkout_coupon");
    toast.info("Coupon removed");
  };


  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    let nextValue = value;
    if (name === "phone" || name === "altPhone") {
      nextValue = value.replace(/\D/g, "");
    }
    setFormData(prev => ({ ...prev, [name]: nextValue }));
    if (errorMessage) setErrorMessage("");
    if (fieldErrors[name]) {
      setFieldErrors(prev => ({ ...prev, [name]: "" }));
    }
  };

  const scrollToFirstCheckoutError = (errors: Record<string, string>) => {
    const orderedFields = [
      "name",
      "phone",
      "altPhone",
      "email",
      "businessName",
      "customerGstin",
      "address",
      "pinCode",
      "city",
      "state",
    ];
    const firstKey = orderedFields.find((key) => Boolean(errors[key])) || Object.keys(errors)[0];
    if (typeof document !== "undefined" && firstKey) {
      const el = document.getElementById(firstKey);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        if (typeof (el as HTMLElement).focus === "function") {
          (el as HTMLElement).focus({ preventScroll: true });
        }
        return;
      }
    }
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const collectStep1Errors = (): Record<string, string> => {
    const errors: Record<string, string> = {};

    if (!formData.name.trim()) errors.name = "Please provide your full name.";
    else if (formData.name.trim().length < 2 || formData.name.trim().length > 50 || !/^[a-zA-Z0-9\s.-]+$/.test(formData.name.trim())) {
      errors.name = "Please enter a valid full name (2-50 characters, special symbols not allowed).";
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!formData.email.trim()) errors.email = "Please provide your email address.";
    else if (formData.email.trim().length > 100 || !emailRegex.test(formData.email.trim())) {
      errors.email = "Please enter a valid email address.";
    }

    if (!formData.phone.trim()) errors.phone = "Please provide your mobile number.";
    else {
      const phoneClean = formData.phone.replace(/[\s-]/g, "");
      if (!/^\d+$/.test(phoneClean)) {
        errors.phone = "Phone number must contain only digits.";
      } else {
        const isIndia = formData.countryCode === "IN" || !formData.countryCode;
        if (isIndia) {
          const check = validateIndianMobile(phoneClean);
          if (!check.isValid) {
            errors.phone = check.error || "Please enter a valid 10-digit Indian mobile number.";
          }
        } else {
          const currentCountryInfo = COUNTRIES.find(c => c.code === formData.countryCode);
          const validLengths = currentCountryInfo?.phoneLength || [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
          if (!validLengths.includes(phoneClean.length)) {
            errors.phone = `Phone numbers for ${currentCountryInfo?.name || "this country"} must be ${validLengths.length === 1 ? 'exactly ' + validLengths[0] : validLengths.join(' or ')} digits.`;
          }
        }
      }
    }

    if (formData.altPhone.trim()) {
      const altPhoneClean = formData.altPhone.trim().replace(/[\s-]/g, "");
      if (!/^\d+$/.test(altPhoneClean)) {
        errors.altPhone = "Alternate phone number must contain only digits.";
      } else {
        const isIndia = formData.countryCode === "IN" || !formData.countryCode;
        if (isIndia) {
          const check = validateIndianMobile(altPhoneClean);
          if (!check.isValid) {
            errors.altPhone = check.error || "Please enter a valid alternate Indian mobile number.";
          }
        } else {
          const currentCountryInfo = COUNTRIES.find(c => c.code === formData.countryCode);
          const validLengths = currentCountryInfo?.phoneLength || [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
          if (!validLengths.includes(altPhoneClean.length)) {
            errors.altPhone = `Alternate phone number for ${currentCountryInfo?.name || "this country"} has an invalid length.`;
          }
        }
      }
    }

    if (formData.isB2b) {
      if (!formData.businessName || !formData.businessName.trim()) {
        errors.businessName = "Please provide your company / business name.";
      } else if (formData.businessName.trim().length < 2 || formData.businessName.trim().length > 100) {
        errors.businessName = "Business name must be between 2 and 100 characters.";
      }

      const gstinClean = (formData.customerGstin || "").trim().toUpperCase();
      const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstinClean) {
        errors.customerGstin = "Please provide your 15-digit Company GSTIN.";
      } else if (!gstinRegex.test(gstinClean)) {
        errors.customerGstin = "Invalid 15-digit GSTIN format (e.g. 27AAPCS1234F1Z5).";
      }
    }

    return errors;
  };

  const collectStep2Errors = (): Record<string, string> => {
    const errors: Record<string, string> = {};

    if (!formData.address.trim()) errors.address = "Please provide your shipping address.";
    else if (formData.address.trim().length < 3) {
      errors.address = "Address must be at least 3 characters.";
    } else if (formData.address.trim().length > 200) {
      errors.address = "Address is too long. Please keep it under 200 characters.";
    }

    if (!formData.pinCode.trim()) {
      errors.pinCode = "Please provide your PIN code.";
    } else if (!/^\d{6}$/.test(formData.pinCode.trim())) {
      errors.pinCode = "PIN code must be exactly 6 digits.";
    } else if (!formData.city.trim() || !formData.state.trim()) {
      errors.pinCode = "Please enter valid Indian PIN code.";
    }

    if (!formData.city.trim()) errors.city = "City is required (auto-detected from PIN).";
    if (!formData.state.trim()) errors.state = "State is required (auto-detected from PIN).";

    return errors;
  };

  const validateStep1 = () => {
    const errors = collectStep1Errors();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setErrorMessage("Please fix the highlighted fields to continue.");
      scrollToFirstCheckoutError(errors);
      return false;
    }

    setFieldErrors({});
    setErrorMessage("");
    return true;
  };

  const validateStep2 = () => {
    const errors = collectStep2Errors();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setErrorMessage("Please fix the highlighted fields to continue.");
      scrollToFirstCheckoutError(errors);
      return false;
    }

    setFieldErrors({});
    setErrorMessage("");
    return true;
  };

  const handleContinueToShipping = (e: React.FormEvent) => {
    e.preventDefault();
    if (validateStep1()) {
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("s4r_checkout_contact", JSON.stringify({
            name: formData.name,
            email: formData.email,
            phone: formData.phone,
            altPhone: formData.altPhone,
            countryCode: formData.countryCode,
          }));
        } catch (e) {}
      }
      setCurrentStep(2);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleContinueToPayment = async () => {
    const needsAddressValidation = showAddressForm || !selectedAddressId || !user;
    const combinedErrors = {
      ...collectStep1Errors(),
      ...(needsAddressValidation ? collectStep2Errors() : {}),
    };
    if (Object.keys(combinedErrors).length > 0) {
      setFieldErrors(combinedErrors);
      setErrorMessage("Please fix the highlighted fields to continue.");
      scrollToFirstCheckoutError(combinedErrors);
      return;
    }
    setFieldErrors({});
    setErrorMessage("");

    // Save contact info to localStorage
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("s4r_checkout_contact", JSON.stringify({
          name: formData.name,
          email: formData.email,
          phone: formData.phone,
          altPhone: formData.altPhone,
          countryCode: formData.countryCode,
        }));
        if (!user) {
          saveGuestCheckoutDraft({
            address: formData.address,
            city: formData.city,
            state: formData.state,
            pinCode: formData.pinCode,
            country: formData.country || "IN",
            isB2b: formData.isB2b,
            businessName: formData.businessName,
            customerGstin: formData.customerGstin,
          });
        }
      } catch (e) {}
    }

    // 2. Validate address
    if (showAddressForm || !selectedAddressId || !user) {
      if (validateStep2()) {
        try {
          const { COUNTRIES } = await import("@/core/utils/countries");
          const selectedCountryObj = COUNTRIES.find(c => c.code.toUpperCase() === (formData.country || "").toUpperCase() || c.name.toLowerCase() === (formData.country || "").toLowerCase());
          const selectedCountryName = selectedCountryObj?.name || (formData.country && formData.country.length >= 2 ? formData.country : "India");
          const finalCountry = selectedCountryName && selectedCountryName.trim().length >= 2 ? selectedCountryName.trim() : "India";
          
          if (user) {
            let targetAddressId: string | null = null;
            const cleanStreet = formData.address.trim();
            const cleanCity = formData.city.trim();
            const cleanState = formData.state.trim();
            const cleanPincode = formData.pinCode.trim();

            if (editingAddressId) {
              await updateAddressAsync({
                addressId: editingAddressId,
                addressData: {
                  street: cleanStreet,
                  city: cleanCity,
                  state: cleanState,
                  pincode: cleanPincode,
                  country: finalCountry,
                  isDefault: true,
                }
              });
              targetAddressId = editingAddressId;
              setEditingAddressId(null);
              toast.success("Address updated successfully");
            } else {
              const updatedUser = await addAddressAsync({
                street: cleanStreet,
                city: cleanCity,
                state: cleanState,
                pincode: cleanPincode,
                country: finalCountry,
                isDefault: true,
              });
              const addresses = updatedUser?.addresses || [];
              const newAddress = addresses[addresses.length - 1];
              targetAddressId = newAddress?.id || String((newAddress as any)?._id || "");
              toast.success("Address saved successfully");
            }

            if (targetAddressId) {
              setSelectedAddressId(targetAddressId);
            }
            setIsManualNewAddress(false);
            setEditingAddressId(null);
            setShowAddressForm(false);
          }
          setCurrentStep(2);
          window.scrollTo({ top: 0, behavior: "smooth" });
        } catch (error: any) {
          const apiMsg = error.response?.data?.message || error.response?.data?.error || error.message || "Failed to save address";
          toast.error(typeof apiMsg === "string" ? apiMsg : "Failed to save address");
        }
      }
    } else {
      if (!selectedAddressId) {
        toast.error("Please select a shipping address");
        return;
      }
      setCurrentStep(2);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleAgreeToPay = async () => {
    if (submitLockRef.current || isProcessing || isPlacingOrder || isRedirectingToGateway) return;

    if (items.length === 0) {
      toast.error("Your cart is empty. Please add items to place a new order.");
      return;
    }

    if (user && !selectedAddressId) {
      toast.error("Please select a shipping address");
      setCurrentStep(1);
      return;
    }

    if (!user) {
      if (!formData.address?.trim()) {
        toast.error("Please provide your delivery address (street / flat / building)");
        setCurrentStep(1);
        return;
      }
      if (!formData.city?.trim() || !formData.state?.trim() || !formData.pinCode?.trim()) {
        toast.error("Please complete your delivery address details");
        setCurrentStep(1);
        return;
      }
    }

    if (formData.isB2b) {
      if (!formData.businessName?.trim()) {
        toast.error("Please provide your company / business name for B2B tax invoice");
        setCurrentStep(1);
        return;
      }
      const gstinClean = (formData.customerGstin || "").trim().toUpperCase();
      const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstinRegex.test(gstinClean)) {
        toast.error("Please enter a valid 15-digit GSTIN (e.g. 27AAPCS1234F1Z5)");
        setCurrentStep(1);
        return;
      }
    }

    // Clear any prior gateway notice/URL state before starting a fresh payment attempt
    setDismissedUrlSignature(urlNoticeSignature);
    setVerificationPhase("idle");
    setRecoveredOrderId(null);
    setResolvedFailureReason(undefined);
    if (typeof window !== "undefined" && window.location.search) {
      window.history.replaceState(null, "", "/checkout");
    }

    submitLockRef.current = true;
    setIsProcessing(true);

    // Look up the dial code to construct the full phone number (using static import)
    const dialCode = COUNTRIES.find(c => c.code === formData.countryCode)?.dialCode || "+91";
    const selectedCountryObj = COUNTRIES.find(c => c.code.toUpperCase() === (formData.country || "").toUpperCase() || c.name.toLowerCase() === (formData.country || "").toLowerCase());
    const selectedCountryName = selectedCountryObj?.name || (formData.country && formData.country.length >= 2 ? formData.country : "India");
    const finalCountry = selectedCountryName && selectedCountryName.trim().length >= 2 ? selectedCountryName.trim() : "India";
    
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("s4r_checkout_contact", JSON.stringify({
          name: formData.name,
          email: formData.email,
          phone: formData.phone,
          altPhone: formData.altPhone,
          countryCode: formData.countryCode,
        }));
        if (!user) {
          saveGuestCheckoutDraft({
            address: formData.address,
            city: formData.city,
            state: formData.state,
            pinCode: formData.pinCode,
            country: formData.country || "IN",
            isB2b: formData.isB2b,
            businessName: formData.businessName,
            customerGstin: formData.customerGstin,
          });
        }
      } catch (e) {}
    }

    const shippingAddress = user && selectedAddressId ? undefined : {
      fullName: formData.name,
      phone: dialCode + formData.phone,
      street: formData.address,
      addressLine1: formData.address,
      city: formData.city,
      state: formData.state,
      pincode: formData.pinCode,
      country: finalCountry
    };

    placeOrder({ 
      shippingAddressId: user ? (selectedAddressId || undefined) : undefined, 
      shippingAddress,
      guestEmail: user ? undefined : formData.email,
      paymentMethod: paymentOption,
      couponCode: appliedCoupon?.code || undefined,
      phone: dialCode + formData.phone,
      fullName: formData.name,
      customerGstin: formData.isB2b && formData.customerGstin ? formData.customerGstin.trim().toUpperCase() : undefined,
      businessName: formData.isB2b && formData.businessName ? formData.businessName.trim() : undefined,
    }, {
      onError: (err: any) => {
        submitLockRef.current = false;
        setIsProcessing(false);
        setIsRedirectingToGateway(false);
        reportCheckoutClientError({
          step: "place_order",
          paymentMethod: paymentOption,
          errorMessage:
            err?.response?.data?.error ||
            err?.response?.data?.message ||
            err?.message ||
            "Order creation failed",
          statusCode: err?.response?.status,
        });
      },
      onSuccess: (data: any) => {
        const resData = data?.data || data || {};
        const method = String(resData.paymentMethod || data?.paymentMethod || paymentOption || "").toLowerCase();
        const gatewayOrderId = resData.gatewayOrderId;
        const hasGatewayRedirect =
          Boolean(resData.gatewayResponse) &&
          (method === "payu" ||
            method === "ccavenue" ||
            method === "snapmint" ||
            (method === "cod" && Boolean(gatewayOrderId)));

        if (hasGatewayRedirect) {
          const ordId = resData.orderNumber || resData.orderId || generatedOrderNumber;
          buildAndSaveConfirmedOrder(ordId, method);
          const gwSession = getActiveGatewaySession();
          if (gwSession && gwSession.mode === "window" && gwSession.windowRef) {
            if (redirectFallbackTimerRef.current) {
              clearTimeout(redirectFallbackTimerRef.current);
              redirectFallbackTimerRef.current = null;
            }
            submitLockRef.current = false;
            setIsRedirectingToGateway(false);
            setIsProcessing(false);
            gatewayWindowRef.current = gwSession.windowRef;
            setGeneratedOrderNumber(ordId);
            setVerifiedGatewayMethod(method);
            setActiveGatewayWindowOrderId(ordId);
            setVerificationPhase("gateway_window");
            return;
          }

          // Fallback _self redirect: keep checkout locked while external page opens, with safety auto-unlock if stalled
          setIsRedirectingToGateway(true);
          if (redirectFallbackTimerRef.current) clearTimeout(redirectFallbackTimerRef.current);
          redirectFallbackTimerRef.current = setTimeout(() => {
            submitLockRef.current = false;
            setIsRedirectingToGateway(false);
            setIsProcessing(false);
            toast.info("Gateway redirect was interrupted or took too long. You can safely retry.");
            reportCheckoutClientError({
              step: "gateway_redirect",
              paymentMethod: method,
              orderNumber: ordId,
              errorMessage: "Gateway redirect timed out (>15s) before leaving checkout",
            });
          }, 15000);
          return;
        }

        // Idempotent retry recovered an already-created pending online order after initial HTTP response timed out
        if (
          !resData.gatewayResponse &&
          resData.orderNumber &&
          resData.orderStatus === "pending_payment" &&
          (method === "payu" ||
            method === "ccavenue" ||
            method === "snapmint" ||
            (method === "cod" && Boolean(gatewayOrderId)))
        ) {
          submitLockRef.current = false;
          setIsRedirectingToGateway(false);
          setIsProcessing(false);
          setGeneratedOrderNumber(resData.orderNumber);
          setVerifiedGatewayMethod(method);
          setRecoveredOrderId(resData.orderNumber);
          setVerificationPhase("verifying");
          return;
        }

        submitLockRef.current = false;
        setIsProcessing(false);

        // Direct UPI / Google Pay
        if ((method === "upi" || method === "gpay") && data?.data?.gatewayResponse) {
          const gw = data.data.gatewayResponse;
          const ordId = gw.orderNumber || data?.data?.orderNumber || data?.data?.orderId || generatedOrderNumber;
          buildAndSaveConfirmedOrder(ordId, method);
          savePendingPaymentOrder({
            orderNumber: ordId,
            gatewayOrderId: data?.data?.gatewayOrderId ? String(data.data.gatewayOrderId) : undefined,
            guestOrderToken: data?.data?.guestOrderToken ? String(data.data.guestOrderToken) : undefined,
            paymentMethod: method,
          });
          setGeneratedOrderNumber(ordId);
          setUpiModalData({
            isOpen: true,
            orderNumber: ordId,
            amount: Number(gw.amount || total),
            upiUri: gw.upiUri,
            payeeName: gw.payeeName,
            payeeVpa: gw.payeeVpa,
          });
          return;
        }

        // Pure COD order completed
        if (method === "cod" && !gatewayOrderId) {
          clearPendingPaymentOrder();
          setIsOrderCompleted(true);
          const ordId = data?.data?.orderNumber || data?.data?.orderId || generatedOrderNumber;
          const codGuestToken = data?.data?.guestOrderToken ? String(data.data.guestOrderToken) : "";
          if (codGuestToken) {
            setConfirmedGuestToken(codGuestToken);
          }
          setGeneratedOrderNumber(ordId);
          const snapshot = buildAndSaveConfirmedOrder(ordId, "cod", codGuestToken || undefined);
          emitPurchaseAnalytics(ordId, snapshot);
          setCurrentStep(3);
          clearCart();
          if (typeof window !== "undefined") {
            const guestSuffix = codGuestToken
              ? `&guestToken=${encodeURIComponent(codGuestToken)}`
              : "";
            window.history.replaceState(
              null,
              "",
              `/checkout?success=true&orderId=${encodeURIComponent(ordId)}${guestSuffix}`
            );
          }
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    });
  };

  const handleUpiSuccess = (confirmedOrderNumber: string) => {
    const upiGuestToken =
      guestTokenParam || confirmedGuestToken || loadPendingPaymentOrder()?.guestOrderToken || "";
    if (upiGuestToken) {
      setConfirmedGuestToken(upiGuestToken);
    }
    clearPendingPaymentOrder();
    setUpiModalData((prev) => ({ ...prev, isOpen: false }));
    setIsOrderCompleted(true);
    setGeneratedOrderNumber(confirmedOrderNumber);
    const snapshot = buildAndSaveConfirmedOrder(
      confirmedOrderNumber,
      "upi",
      upiGuestToken || undefined
    );
    emitPurchaseAnalytics(confirmedOrderNumber, snapshot);
    setCurrentStep(3);
    clearCart();
    if (typeof window !== "undefined") {
      const guestSuffix = upiGuestToken
        ? `&guestToken=${encodeURIComponent(upiGuestToken)}`
        : "";
      window.history.replaceState(
        null,
        "",
        `/checkout?success=true&orderId=${encodeURIComponent(confirmedOrderNumber)}${guestSuffix}`
      );
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleCreateOrderForGooglePay = async (): Promise<string | null> => {
    if (!user && !selectedAddressId) {
      if (!formData.name?.trim() || !formData.email?.trim() || !formData.phone?.trim() || !formData.address?.trim()) {
        toast.error("Please complete your delivery address details first");
        setCurrentStep(1);
        return null;
      }
      if (!formData.city?.trim() || !formData.state?.trim() || !formData.pinCode?.trim()) {
        toast.error("Please complete your delivery address details first");
        setCurrentStep(1);
        return null;
      }
    }

    try {
      const { COUNTRIES } = await import("@/core/utils/countries");
      const dialCode = COUNTRIES.find((c) => c.code === formData.countryCode)?.dialCode || "+91";
      const selectedCountryObj = COUNTRIES.find(
        (c) =>
          c.code.toUpperCase() === (formData.country || "").toUpperCase() ||
          c.name.toLowerCase() === (formData.country || "").toLowerCase()
      );
      const selectedCountryName =
        selectedCountryObj?.name ||
        (formData.country && formData.country.length >= 2 ? formData.country : "India");
      const finalCountry =
        selectedCountryName && selectedCountryName.trim().length >= 2 ? selectedCountryName.trim() : "India";

      const shippingAddress = user && selectedAddressId ? undefined : {
        fullName: formData.name,
        phone: dialCode + formData.phone,
        street: formData.address,
        addressLine1: formData.address,
        city: formData.city,
        state: formData.state,
        pincode: formData.pinCode,
        country: finalCountry,
      };

      const result: any = await placeOrderAsync({
        shippingAddressId: user ? (selectedAddressId || undefined) : undefined,
        shippingAddress,
        guestEmail: user ? undefined : formData.email,
        paymentMethod: "upi",
        couponCode: appliedCoupon?.code || undefined,
        phone: dialCode + formData.phone,
        fullName: formData.name,
        customerGstin: formData.isB2b && formData.customerGstin ? formData.customerGstin.trim().toUpperCase() : undefined,
        businessName: formData.isB2b && formData.businessName ? formData.businessName.trim() : undefined,
      });

      const ordId = result?.data?.orderNumber || result?.data?.gatewayOrderId || result?.data?.orderId;
      if (ordId) {
        savePendingPaymentOrder({
          orderNumber: result?.data?.orderNumber || ordId,
          gatewayOrderId: result?.data?.gatewayOrderId ? String(result.data.gatewayOrderId) : undefined,
          guestOrderToken: result?.data?.guestOrderToken ? String(result.data.guestOrderToken) : undefined,
          paymentMethod: "upi",
        });
        setGeneratedOrderNumber(ordId);
        return ordId;
      }
      return null;
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        err?.message ||
        "Could not initialize order for Google Pay";
      toast.error(errMsg);
      reportCheckoutClientError({
        step: "upi_init",
        paymentMethod: "upi",
        errorMessage: errMsg,
        statusCode: err?.response?.status,
      });
      return null;
    }
  };

  const totalItemCount = items.reduce((s, it) => s + it.quantity, 0);

  const renderOrderSummaryDetails = () => (
    <>
      {/* Promo Coupon Input / Applied Box */}
      <div className="mb-2.5">
        {!user ? (
          <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs transition-all shadow-[inset_0_1px_2px_rgba(245,158,11,0.04)]">
            <div className="flex items-center gap-1.5 min-w-0">
              <TagIcon className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span className="text-[11px] text-neutral-700 font-medium truncate">
                Have promo? <strong className="font-semibold text-neutral-900">Sign in for discounts</strong>
              </span>
            </div>
            <Link
              href="/login?redirect=/checkout"
              className="shrink-0 px-2.5 py-1 bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-[10px] rounded-lg shadow-xs transition-all whitespace-nowrap"
            >
              Sign In →
            </Link>
          </div>
        ) : appliedCoupon ? (
          <div className="bg-emerald-50/90 border border-emerald-200/90 text-emerald-800 px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-between shadow-[inset_0_1px_2px_rgba(16,185,129,0.04)]">
            <div className="flex items-center gap-1.5 truncate">
              <CheckCircleIcon className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="truncate">Coupon <strong>{appliedCoupon.code}</strong> applied!</span>
            </div>
            <button
              type="button"
              onClick={handleRemoveCoupon}
              className="text-emerald-700 hover:text-emerald-900 font-bold text-xs ml-2 underline cursor-pointer shrink-0"
            >
              Remove
            </button>
          </div>
        ) : (
          <div className="bg-slate-50/80 border border-slate-200/90 rounded-xl p-2.5 flex flex-col gap-2">
            <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 flex items-center gap-2 focus-within:border-slate-900 focus-within:ring-2 focus-within:ring-slate-900/10 transition-all">
              <TagIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                placeholder="Enter promo code"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    setApplyingCouponSource("__MANUAL__");
                    handleApplyCoupon().finally(() => setApplyingCouponSource(null));
                  }
                }}
                className="flex-1 min-w-0 py-1 text-xs font-mono font-bold uppercase text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-slate-400 focus:outline-none bg-transparent"
              />
              <button
                type="button"
                onClick={() => {
                  setApplyingCouponSource("__MANUAL__");
                  handleApplyCoupon().finally(() => setApplyingCouponSource(null));
                }}
                disabled={validateCouponMutation.isPending || !couponInput.trim()}
                className="px-3 py-1.5 bg-slate-900 hover:bg-black disabled:bg-slate-200 disabled:text-slate-400 text-white text-[11px] font-bold uppercase tracking-wider rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
              >
                {applyingCouponSource === "__MANUAL__" ? "..." : "Apply"}
              </button>
            </div>

            {/* Quick-apply active offers */}
            {publicCoupons.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Offers:</span>
                {publicCoupons.slice(0, 3).map((pc) => {
                  const minSpend = pc.minPurchase || 0;
                  const isMinOk = minSpend === 0 || subtotal >= minSpend;
                  const scopeCheck = checkCouponCartScopeEligibility(pc, items);
                  const isEligible = isMinOk && scopeCheck.eligible;
                  const disabledReason = !scopeCheck.eligible
                    ? scopeCheck.reason
                    : !isMinOk
                      ? `Min order ₹${minSpend}`
                      : undefined;

                  return (
                    <button
                      key={pc._id || pc.code}
                      type="button"
                      title={disabledReason || `Apply ${pc.code}`}
                      onClick={() => {
                        const itemsPayload = buildCouponItemsPayload(items);
                        setApplyingCouponSource(pc.code || null);
                        validateCouponMutation.mutateAsync({
                          code: pc.code,
                          items: itemsPayload,
                          cartTotal: subtotal,
                        }).then((res) => {
                          setAppliedCoupon({
                            code: res.code,
                            discountAmount: res.discountAmount,
                          });
                          localStorage.setItem("s4r_checkout_coupon", JSON.stringify({ code: res.code, discountAmount: res.discountAmount }));
                          toast.success(res.message || `Coupon "${res.code}" applied!`);
                          setCouponInput("");
                        }).catch((err: any) => {
                          toast.error(err?.response?.data?.error || err?.response?.data?.message || `Coupon "${pc.code}" cannot be applied to current cart`);
                        }).finally(() => {
                          setApplyingCouponSource(null);
                        });
                      }}
                      disabled={validateCouponMutation.isPending || !isEligible}
                      className={`text-[10px] font-mono font-bold px-2 py-1 rounded-md border border-dashed flex items-center gap-1 transition-colors ${
                        isEligible
                          ? "bg-white hover:border-slate-900 text-slate-800 border-slate-300 cursor-pointer shadow-2xs"
                          : "bg-slate-100/70 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed"
                      }`}
                    >
                      <span>{applyingCouponSource === pc.code ? "Applying..." : pc.code}</span>
                      <span className="text-[9.5px] font-sans font-semibold text-banner">
                        {pc.discountType === "percent" ? `${pc.discountValue}%` : `₹${pc.discountValue}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Items Preview List + View All Modal Trigger */}
      {(() => {
        const getItemShipFee = (item: any) => {
          const p = item?.product || {};
          return (
            Number((p as any).shippingFee) ||
            Number((p as any).shippingCost) ||
            Number((p as any).attributes?.ship_cost) ||
            0
          );
        };
        const surchargeItemCount = items.filter((item) => getItemShipFee(item) > 0).length;
        const PREVIEW_ITEM_LIMIT = 2;
        const visibleItems = items.slice(0, PREVIEW_ITEM_LIMIT);
        const hiddenItemCount = Math.max(0, items.length - PREVIEW_ITEM_LIMIT);

        const renderSummaryItemRow = (item: any, compact = true) => {
          const product = item.product || {};
          const name = product.name || "Riding Gear";
          const liveProd =
            liveProductMap.get(String(item.productId)) ||
            (item.product?.sku ? liveProductMap.get(String(item.product.sku)) : undefined) ||
            (item.sku ? liveProductMap.get(String(item.sku)) : undefined) ||
            (item.variantId ? liveProductMap.get(String(item.variantId)) : undefined);
          const normVar = item.variantId ? String(item.variantId).trim().toLowerCase() : "";
          const matchedVariant = normVar
            ? liveProd?.variants?.find(
                (v: any) =>
                  String(v.id || "").trim().toLowerCase() === normVar ||
                  String(v.sku || "").trim().toLowerCase() === normVar
              )
            : undefined;
          const { unitPrice: price, originalPrice: mrp } = resolveLiveItemPrices(item);
          const hasItemDiscount = mrp > price && price > 0;
          const itemShipFee = getItemShipFee(item);
          const liveVarImg =
            matchedVariant?.imageUrl ||
            matchedVariant?.images?.[0]?.url ||
            (() => {
              const selCol = String((item.product as any)?.selectedColor || "").trim().toLowerCase();
              if (!selCol || !liveProd?.colorImages) return undefined;
              const cMap =
                liveProd.colorImages instanceof Map
                  ? Object.fromEntries(liveProd.colorImages)
                  : liveProd.colorImages;
              const matchKey = Object.keys(cMap).find((k) => k.trim().toLowerCase() === selCol);
              return matchKey ? cMap[matchKey] : undefined;
            })();
          const checkoutImgItem = liveVarImg
            ? { ...item, image: liveVarImg }
            : liveProd
              ? {
                  ...item,
                  product: {
                    ...(item.product || {}),
                    variants: liveProd.variants || (item.product as any)?.variants,
                    colorImages: liveProd.colorImages || (item.product as any)?.colorImages,
                  },
                }
              : item;
          return (
            <div
              key={`${item.productId}-${item.variantId}`}
              className={`flex items-start sm:items-center gap-2.5 group ${compact ? "py-1" : "py-3 first:pt-0 last:pb-0"}`}
            >
              <div
                className={`relative ${
                  compact ? "w-10 h-10 lg:w-9 lg:h-9" : "w-12 h-12 sm:w-14 sm:h-14"
                } bg-slate-50 rounded-lg overflow-hidden shrink-0 border border-slate-200 group-hover:border-slate-300 transition-colors`}
              >
                <CartItemImage
                  item={checkoutImgItem}
                  alt={name}
                  className="object-contain p-0.5"
                  sizes={compact ? "40px" : "56px"}
                />
              </div>

              <div className="flex flex-col flex-1 min-w-0">
                <span
                  className={`font-bold ${
                    compact ? "text-[11px] line-clamp-1" : "text-xs sm:text-[13px] line-clamp-2"
                  } text-slate-900 uppercase leading-snug`}
                >
                  {name}
                </span>
                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                  <span className={`${compact ? "text-[10px]" : "text-[11px]"} text-slate-500 font-medium`}>
                    Qty: {item.quantity}
                  </span>
                  {itemShipFee > 0 && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] sm:text-[10px] font-semibold leading-none">
                      <TruckIcon className="w-2.5 h-2.5 shrink-0 text-emerald-600" />
                      {item.quantity > 1
                        ? `+${formatPrice(itemShipFee)} × ${item.quantity} = ${formatPrice(itemShipFee * item.quantity)} Shipping`
                        : `+${formatPrice(itemShipFee)} Shipping`}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-end shrink-0">
                {hasItemDiscount && (
                  <span className="text-[10px] text-slate-400 line-through">
                    {formatPrice(mrp * item.quantity)}
                  </span>
                )}
                <div className={`${compact ? "text-xs" : "text-xs sm:text-sm"} font-bold text-slate-900`}>
                  {formatPrice(price * item.quantity)}
                </div>
              </div>
            </div>
          );
        };

        return (
          <>
            <div className="flex flex-col divide-y divide-slate-100 mb-2.5">
              {visibleItems.map((item) => renderSummaryItemRow(item, true))}
            </div>

            {hiddenItemCount > 0 && (
              <button
                type="button"
                onClick={() => setIsItemsModalOpen(true)}
                className="w-full mb-3 py-2 px-3 rounded-lg border border-slate-200 bg-slate-50/90 hover:bg-slate-100 hover:border-slate-300 text-xs font-semibold text-slate-700 flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="truncate">
                  +{hiddenItemCount} more {hiddenItemCount === 1 ? "item" : "items"}
                </span>
                <span className="text-emerald-700 font-bold shrink-0">
                  View all ({items.length}) →
                </span>
              </button>
            )}

            {/* Cost Breakdown */}
            <div className="flex flex-col gap-1.5 p-3 bg-slate-50 border border-slate-200/80 rounded-lg">
              {(() => {
                let mrpTotal = 0;
                let liveSub = 0;
                for (const it of items) {
                  const { unitPrice, originalPrice } = resolveLiveItemPrices(it);
                  mrpTotal += originalPrice * it.quantity;
                  liveSub += unitPrice * it.quantity;
                }
                const saleSavings = Math.max(0, mrpTotal - liveSub);
                if (saleSavings <= 0) return null;
                return (
                  <>
                    <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                      <span>MRP Total</span>
                      <span className="text-slate-900 font-semibold">{formatPrice(mrpTotal)}</span>
                    </div>
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className="text-emerald-700">Product Discount</span>
                      <span className="text-emerald-700 font-bold">-{formatPrice(saleSavings)}</span>
                    </div>
                  </>
                );
              })()}
              <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                <span>Subtotal</span>
                <span className="text-slate-900 font-semibold">{formatPrice(subtotal)}</span>
              </div>

              {couponDiscount > 0 && appliedCoupon && (
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className="text-emerald-700 flex items-center gap-1">
                    Coupon ({appliedCoupon.code})
                  </span>
                  <span className="text-emerald-700 font-bold">-{formatPrice(couponDiscount)}</span>
                </div>
              )}

              <div className="flex items-start justify-between text-xs font-medium text-slate-500 gap-2">
                <div className="flex flex-col">
                  <span className="inline-flex items-center gap-1 text-slate-600">
                    <TruckIcon className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Shipping</span>
                  </span>
                  {hasHeavyItemSurcharge && (
                    <span className="text-[10px] font-normal leading-tight mt-0.5">
                      {qualifiesForFreeShipping ? (
                        <>
                          <span className="text-emerald-700 font-medium">Standard shipping free</span>
                          <span className="text-slate-400">
                            {surchargeItemCount >= 2
                              ? " • Total of item-specific delivery charges"
                              : " • Item-specific delivery"}
                          </span>
                        </>
                      ) : (
                        <span className="text-emerald-700">
                          {surchargeItemCount >= 2
                            ? "Includes total item-specific delivery charges"
                            : "Includes item-specific delivery"}
                        </span>
                      )}
                    </span>
                  )}
                </div>
                <span className={shippingCost === 0 ? "text-emerald-700 font-bold uppercase shrink-0" : "text-emerald-700 font-bold shrink-0"}>
                  {shippingCost === 0 ? "Free" : formatPrice(shippingCost)}
                </span>
              </div>

              {isItemsModalOpen && (
                <div
                  className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4"
                  onClick={() => setIsItemsModalOpen(false)}
                  role="dialog"
                  aria-modal="true"
                  aria-label="Order items breakdown"
                >
                  <div
                    className="w-full sm:max-w-lg md:max-w-xl bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[88vh] sm:max-h-[82vh] overflow-hidden"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-white shrink-0">
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900">
                          Order Items ({items.length})
                        </h3>
                        <p className="text-[11px] sm:text-xs text-slate-500">
                          All items &amp; item-specific shipping charges
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsItemsModalOpen(false)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                        aria-label="Close items modal"
                      >
                        <XMarkIcon className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="overflow-y-auto px-4 sm:px-5 py-3 divide-y divide-slate-100 flex-1">
                      {items.map((item) => renderSummaryItemRow(item, false))}
                    </div>

                    <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-t border-slate-200 shrink-0 space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span>Subtotal</span>
                        <span className="font-semibold text-slate-900">{formatPrice(subtotal)}</span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span>Shipping</span>
                        <span className="font-bold text-emerald-700">
                          {shippingCost === 0 ? "FREE" : formatPrice(shippingCost)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-200/80">
                        <span>Total Payable</span>
                        <span>{formatPrice(total)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsItemsModalOpen(false)}
                        className="w-full sm:hidden mt-1 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                </div>
              )}

        {paymentOption === "cod" && codHandlingFee > 0 && (
          <div className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span>COD Handling Fee</span>
            <span className="text-slate-900 font-bold">+{formatPrice(codHandlingFee)}</span>
          </div>
        )}

        {isGstExclusive ? (
          <div className="flex items-center justify-between text-xs font-medium text-slate-600">
            <span>GST ({taxRateLabel})</span>
            <span className="text-slate-900 font-bold">+{formatPrice(estimatedTax)}</span>
          </div>
        ) : (
          <div className="text-xs font-medium text-slate-500">
            GST (Included in price)
          </div>
        )}
      </div>
          </>
        );
      })()}

      {/* Total */}
      <div className="flex items-center justify-between pt-2.5 mt-0.5">
        <span className="text-sm font-bold text-slate-900">Total Payable</span>
        <span className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
          {formatPrice(total)}
        </span>
      </div>
      {(() => {
        let mrpTotal = 0;
        let liveSub = 0;
        for (const it of items) {
          const { unitPrice, originalPrice } = resolveLiveItemPrices(it);
          mrpTotal += originalPrice * it.quantity;
          liveSub += unitPrice * it.quantity;
        }
        const totalSavings = Math.max(0, mrpTotal - liveSub) + couponDiscount;
        if (totalSavings <= 0) return null;
        return (
          <div className="mt-2.5 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold text-center">
            You&apos;ll save {formatPrice(totalSavings)} on this order!
          </div>
        );
      })()}
    </>
  );

  return (
    <div className="w-full min-h-screen bg-[#f6f8fb] flex flex-col font-sans relative">
      
      {/* Top Banner */}
      <TopBanner
        message="Helmets, jackets, gloves: 100% genuine, EMI and COD available."
      />

      {/* Navbar with Brand Logo */}
      <div className="bg-[#161616] border-b border-[#2a2a2a] relative z-40">
        <Navbar
          logoText="Store4Riders"
          theme="dark-solid"
        />
      </div>

      {/* Breadcrumb Navigation */}
      <Breadcrumb items={[
        { label: "HOME", href: "/" },
        { label: "CART", href: "/cart" },
        { label: "CHECKOUT" }
      ]} />

      {/* Main Content */}
      <main className="max-w-[1400px] w-full mx-auto px-3 sm:px-6 lg:px-8 pt-2 pb-36 lg:pt-2 lg:pb-8 flex-1 [&_input]:scroll-mb-32 [&_textarea]:scroll-mb-32 [&_select]:scroll-mb-32">
        
        {/* ========================================================================= */}
        {/* ACTIVE GATEWAY VERIFICATION SCREEN (Auto-polling bank confirmation)       */}
        {/* ========================================================================= */}
        {isRecoveringPendingOrder && verificationPhase !== "verifying" && currentStep !== 3 ? (
          <div className="max-w-xl mx-auto py-8 sm:py-12 px-4 sm:px-8 text-center flex flex-col items-center bg-white rounded-xl sm:rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] border border-slate-200/90 animate-in fade-in duration-200 my-4 sm:my-6">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-900 flex items-center justify-center mb-4">
              <div className="w-6 h-6 border-[3px] border-slate-900 border-t-transparent rounded-full animate-spin" />
            </div>
            <h1 className="font-sans text-lg sm:text-xl font-black text-slate-900 tracking-tight uppercase mb-1.5">
              CHECKING CHECKOUT SESSION...
            </h1>
            <p className="text-slate-600 text-xs sm:text-sm max-w-md leading-relaxed font-sans">
              Checking whether your previous checkout session was completed before continuing.
            </p>
          </div>
        ) : verificationPhase === "gateway_window" && activeGatewayWindowOrderId && currentStep !== 3 ? (
          <div className="max-w-xl mx-auto py-8 sm:py-12 px-4 sm:px-8 text-center flex flex-col items-center bg-white rounded-xl sm:rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] border border-slate-200/90 animate-in fade-in duration-300 my-4 sm:my-6">
            <div className="w-14 h-14 rounded-2xl bg-slate-900 text-white flex items-center justify-center mb-5 relative">
              <LockClosedIcon className="w-6 h-6 text-emerald-400" />
            </div>

            <h1 className="font-sans text-xl sm:text-2xl font-black text-slate-900 tracking-tight uppercase mb-2">
              COMPLETE PAYMENT IN {formatGatewayDisplayName(verifiedGatewayMethod).toUpperCase()} WINDOW
            </h1>

            <div className="flex flex-wrap items-center justify-center gap-2 mb-3">
              <span className="inline-block text-[11px] font-mono font-bold bg-slate-100 text-slate-800 px-3 py-1 rounded-md border border-slate-200">
                Order Ref: #{activeGatewayWindowOrderId}
              </span>
              <span className="inline-block text-[11px] font-mono font-bold bg-blue-50 text-blue-800 px-2.5 py-1 rounded-md border border-blue-200 tabular-nums">
                {String(Math.floor(gatewayWindowElapsedSec / 60)).padStart(2, "0")}:
                {String(gatewayWindowElapsedSec % 60).padStart(2, "0")}
              </span>
            </div>

            <p className="text-slate-600 text-xs sm:text-sm max-w-md mb-4 leading-relaxed font-sans">
              Finish your payment in the opened {formatGatewayDisplayName(verifiedGatewayMethod)} window.{" "}
              <strong className="text-slate-900">
                This checkout page stays synced with your bank automatically
              </strong>{" "}
              — even if the gateway page hangs or takes longer on slow networks.
            </p>

            {gatewayWindowElapsedSec >= 60 && (
              <div className="w-full max-w-md mb-3 bg-blue-50 border border-blue-200 rounded-xl px-3.5 py-2.5 text-left text-xs text-blue-950">
                <strong>Gateway page stuck or taking too long?</strong> If you already completed payment (for example, PayU shows &ldquo;transaction is not yet complete&rdquo;), click <strong>I&apos;ve Paid — Verify Now</strong> below. Do not pay twice.
              </div>
            )}

            {isNetworkWeakOrOffline && (
              <div className="w-full max-w-md mb-3 bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2.5 text-left text-xs text-amber-950 font-medium">
                <strong>Weak or disconnected internet detected.</strong> We will automatically verify your order once your connection stabilizes.
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => manualVerifyTriggerRef.current?.()}
                disabled={isCheckingWindowNow}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer flex items-center gap-2"
              >
                {isCheckingWindowNow ? (
                  <>
                    <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Checking Bank Status...</span>
                  </>
                ) : (
                  <span>I&apos;ve Paid — Verify Now</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  try {
                    if (gatewayWindowRef.current && !gatewayWindowRef.current.closed) {
                      gatewayWindowRef.current.focus();
                      return;
                    }
                  } catch {
                    // Ignore focus error
                  }
                  toast.info("Gateway window was closed. Checking payment status with your bank...");
                  setRecoveredOrderId(activeGatewayWindowOrderId);
                  setActiveGatewayWindowOrderId(null);
                  setVerificationPhase("verifying");
                }}
                className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Focus Payment Window
              </button>

              <button
                type="button"
                onClick={() => {
                  try {
                    if (gatewayWindowRef.current && !gatewayWindowRef.current.closed) {
                      gatewayWindowRef.current.close();
                    }
                  } catch {
                    // Ignore close error
                  }
                  gatewayWindowRef.current = null;
                  setActiveGatewaySession(null);
                  const closingId = activeGatewayWindowOrderId;
                  setActiveGatewayWindowOrderId(null);
                  setRecoveredOrderId(closingId);
                  setVerificationPhase("verifying");
                }}
                className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 text-xs font-medium rounded-lg transition-colors cursor-pointer"
              >
                Cancel &amp; Choose Another Method
              </button>
            </div>
          </div>
        ) : verificationPhase === "verifying" && currentStep !== 3 ? (
          <div className="max-w-xl mx-auto py-8 sm:py-12 px-4 sm:px-8 text-center flex flex-col items-center bg-white rounded-xl sm:rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] border border-slate-200/90 animate-in fade-in duration-300 my-4 sm:my-6">
            <div className="w-14 h-14 rounded-2xl bg-slate-900 text-white flex items-center justify-center mb-5 relative">
              <div className="w-7 h-7 border-[3px] border-white border-t-transparent rounded-full animate-spin" />
            </div>

            <h1 className="font-sans text-xl sm:text-2xl font-black text-slate-900 tracking-tight uppercase mb-2">
              CONFIRMING YOUR PAYMENT...
            </h1>

            {(activeVerifyOrderId || generatedOrderNumber) && (
              <span className="inline-block text-[11px] font-mono font-bold bg-slate-100 text-slate-800 px-3 py-1 rounded-md border border-slate-200 mb-3">
                Order Ref: #{activeVerifyOrderId || generatedOrderNumber}
              </span>
            )}

            <p className="text-slate-600 text-xs sm:text-sm max-w-md mb-4 leading-relaxed font-sans">
              We are verifying final payment confirmation with {formatGatewayDisplayName(verifiedGatewayMethod)} &amp; your bank.{" "}
              <strong className="text-slate-900">Please do not close, refresh, or press back.</strong>
            </p>

            {/* Circular Countdown Timer */}
            <div className="mb-4 flex flex-col items-center gap-1.5">
              <div className="relative w-20 h-20 flex items-center justify-center">
                <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    fill="none"
                    stroke="#e2e8f0"
                    strokeWidth="5"
                  />
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 34}
                    strokeDashoffset={
                      2 * Math.PI * 34 * (1 - verifySecondsLeft / totalVerifySeconds)
                    }
                    className="transition-all duration-1000 ease-linear"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-sm font-black font-mono text-slate-900 tabular-nums leading-none">
                    00:{String(verifySecondsLeft).padStart(2, "0")}
                  </span>
                  <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 mt-0.5">
                    sec
                  </span>
                </div>
              </div>
            </div>

            <div className="w-full max-w-md bg-blue-50/80 border border-blue-200/80 rounded-xl p-3.5 text-left flex items-start gap-2.5">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-blue-600 animate-ping mt-1 shrink-0" />
              <div className="flex flex-col gap-0.5 text-xs text-blue-950 flex-1">
                <span className="font-bold">
                  {`Checking bank settlement status (Check ${verificationAttempt} of ${PAYMENT_VERIFY_RETRY_DELAYS_MS.length + 1})...`}
                </span>
                <span className="text-[11px] text-blue-800 leading-relaxed">
                  Bank and UPI settlements typically take 2–15 seconds to confirm after redirect. If money was debited, your order will be confirmed automatically.
                </span>
              </div>
            </div>

            {isNetworkWeakOrOffline && (
              <div className="w-full max-w-md mt-3 bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2.5 text-left text-xs text-amber-950 font-medium">
                <strong>Weak or disconnected internet detected.</strong> We will automatically verify your order as soon as your network stabilizes — please do not pay twice.
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => manualVerifyTriggerRef.current?.()}
                disabled={isCheckingVerificationNow}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer flex items-center gap-2"
              >
                {isCheckingVerificationNow ? (
                  <>
                    <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Checking Bank Status...</span>
                  </>
                ) : (
                  <span>Check Status Now</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  handleDismissPaymentNotice();
                  setCurrentStep(2);
                }}
                className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Didn&apos;t pay? Back to Checkout
              </button>
            </div>
          </div>
        ) : isDedicatedPendingView ? (
          <div
            role="status"
            aria-live="polite"
            className="relative max-w-2xl mx-auto py-7 sm:py-10 px-4 sm:px-8 flex flex-col items-center text-center bg-white rounded-xl sm:rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] border border-slate-200/90 animate-in fade-in duration-300 my-4 sm:my-6"
          >
            <button
              type="button"
              onClick={handleDismissPaymentNotice}
              aria-label="Dismiss payment notice"
              className="absolute top-3.5 right-3.5 min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <XMarkIcon className="w-4 h-4 stroke-[2]" aria-hidden="true" />
            </button>

            <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mb-4">
              <ClockIcon className="w-7 h-7 stroke-[2]" aria-hidden="true" />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 mb-2.5">
              <span className="text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-900 px-2.5 py-0.5 rounded-full border border-amber-200">
                Awaiting Bank Confirmation
              </span>
              {pendingDisplayOrderRef && (
                <span className="text-[11px] font-mono font-bold bg-slate-100 text-slate-800 px-2.5 py-0.5 rounded-md border border-slate-200">
                  Order Ref: #{pendingDisplayOrderRef}
                </span>
              )}
            </div>

            <h1 className="font-sans text-xl sm:text-2xl font-black text-slate-900 tracking-tight uppercase mb-2">
              Bank Confirmation Still Processing
            </h1>

            <p className="text-slate-700 text-xs sm:text-sm max-w-lg mb-5 leading-relaxed font-sans">
              <strong className="text-slate-900">You don&apos;t need to wait on this page.</strong>{" "}
              It is completely safe to close this tab or continue shopping. If money was deducted,{" "}
              <strong className="text-slate-900">please do not pay again</strong> — our system is automatically synced with your bank.
            </p>

            <div className="w-full bg-slate-50 border border-slate-200/90 rounded-xl p-4 sm:p-5 text-left space-y-3 mb-5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                What happens next
              </p>
              <div className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed">
                <span className="w-2 h-2 rounded-full bg-emerald-600 mt-1.5 shrink-0" aria-hidden="true" />
                <div>
                  <strong className="text-slate-900 block">If your payment goes through (usually 2–15 minutes):</strong>
                  <span>
                    Your order will confirm automatically and we&apos;ll send your Order Confirmation email &amp; WhatsApp
                    {(formData.email || user?.email) ? (
                      <> to <strong className="text-slate-900">{formData.email || user?.email}</strong></>
                    ) : null}
                    .
                  </span>
                </div>
              </div>
              <div className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed">
                <span className="w-2 h-2 rounded-full bg-amber-600 mt-1.5 shrink-0" aria-hidden="true" />
                <div>
                  <strong className="text-slate-900 block">If your payment wasn&apos;t captured:</strong>
                  <span>
                    No order will be billed twice. Any temporary hold or deduction is automatically refunded by your bank within <strong>24–48 hours (UPI)</strong> or <strong>1–5 business days (cards/netbanking)</strong>.
                  </span>
                </div>
              </div>
            </div>

            {pendingStatusNote && (
              <div className="w-full mb-4 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 font-medium text-left">
                {pendingStatusNote}
              </div>
            )}

            <div className="w-full flex flex-col sm:flex-row items-center justify-center gap-2.5">
              {pendingDisplayOrderRef && (
                <button
                  type="button"
                  onClick={handleCheckPendingTimeoutNow}
                  disabled={isCheckingPendingStatus}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs uppercase tracking-wider rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  {isCheckingPendingStatus ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Checking Bank Status...</span>
                    </>
                  ) : (
                    <span>Check Status Now</span>
                  )}
                </button>
              )}

              {user && pendingDisplayOrderRef && (
                <Link
                  href={`/account/orders/${encodeURIComponent(pendingDisplayOrderRef)}`}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 bg-banner hover:bg-[#e8451c] text-white font-bold text-xs uppercase tracking-wider rounded-lg transition-colors inline-flex items-center justify-center"
                >
                  View Order Status
                </Link>
              )}

              <Link
                href="/products"
                className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-bold text-xs uppercase tracking-wider rounded-lg transition-colors inline-flex items-center justify-center"
              >
                Continue Shopping
              </Link>
            </div>

            <button
              type="button"
              onClick={handleDismissPaymentNotice}
              className="mt-4 px-3 py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 underline underline-offset-4 transition-colors cursor-pointer"
            >
              Didn&apos;t pay? Dismiss
            </button>
          </div>
        ) : currentStep === 3 ? (
          <div className="max-w-2xl mx-auto py-7 sm:py-10 px-4 sm:px-8 text-center flex flex-col items-center bg-white rounded-xl sm:rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] border border-slate-200/90 animate-in fade-in zoom-in-95 duration-300 my-4 sm:my-6">
            {/* Green Checkmark Badge */}
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-emerald-600 text-white flex items-center justify-center mb-4 shadow-sm">
              <CheckIcon className="w-6 h-6 sm:w-7 sm:h-7 stroke-[2.5]" />
            </div>

            {/* Modern Heading: ORDER CONFIRMED! / PAYMENT SUCCESS! */}
            <h1 className="font-sans text-2xl sm:text-3xl font-black text-slate-900 tracking-tight uppercase mb-2">
              {(confirmedDisplayMethod || (isOrderCompleted ? paymentOption : "")) === "cod"
                ? "ORDER CONFIRMED!"
                : "PAYMENT SUCCESS!"}
            </h1>

            <p className="text-slate-500 text-xs sm:text-sm max-w-md mb-3 leading-relaxed font-sans">
              Thank you for shopping with Store4Riders. Your order <strong>#{generatedOrderNumber}</strong> has been confirmed. A receipt and tracking details have been sent to {formData.email || user?.email ? <strong>{formData.email || user?.email}</strong> : "your registered email address"}.
            </p>

            {/* Payment Method Badge */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 my-2 text-xs text-slate-700 flex items-center justify-between w-full font-sans">
              <span className="font-semibold text-slate-500">Payment Method:</span>
              <span className="font-black text-slate-900 uppercase">
                {(confirmedDisplayMethod || (isOrderCompleted ? paymentOption : "ONLINE PAYMENT")).toUpperCase()}
              </span>
            </div>

            {/* Delivery Address Card */}
            {(confirmedOrder?.shippingAddress?.street || formData.address) && (
              <div className="w-full bg-slate-50 border border-slate-200/90 rounded-xl p-4 my-2.5 text-left font-sans shadow-2xs">
                <div className="flex items-center gap-2 mb-2 text-slate-800 font-bold text-xs uppercase tracking-wider">
                  <TruckIcon className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Delivery Address</span>
                </div>
                <p className="text-sm font-extrabold text-slate-900 leading-snug">
                  {confirmedOrder?.shippingAddress?.name || formData.name || user?.name || "Customer"}
                </p>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {confirmedOrder?.shippingAddress?.street || formData.address}
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {(confirmedOrder?.shippingAddress?.city || formData.city)}, {(confirmedOrder?.shippingAddress?.state || formData.state)} - {(confirmedOrder?.shippingAddress?.pincode || formData.pinCode)}
                </p>
                {(confirmedOrder?.shippingAddress?.phone || formData.phone) && (
                  <p className="text-xs text-slate-600 mt-1.5 font-medium">
                    Phone: <span className="font-bold text-slate-900">{confirmedOrder?.shippingAddress?.phone || formData.phone}</span>
                  </p>
                )}
              </div>
            )}

            {/* Itemized Order Summary */}
            {confirmedOrder?.items && confirmedOrder.items.length > 0 && (
              <div className="w-full bg-white border border-slate-200 rounded-xl p-4 my-2.5 text-left font-sans shadow-2xs">
                <div className="flex items-center justify-between mb-3 border-b border-slate-100 pb-2.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Order Items ({confirmedOrder.items.length})
                  </span>
                  <span className="text-xs font-black text-slate-900">
                    {formatPrice(confirmedOrder.pricing.total)}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {confirmedOrder.items.map((it, idx) => (
                    <div key={it.id || idx} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative w-12 h-12 bg-slate-50 border border-slate-200 rounded-lg p-1 shrink-0 overflow-hidden">
                          <CartItemImage
                            src={it.image}
                            alt={it.name}
                            sizes="48px"
                            className="object-contain"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate leading-snug">{it.name}</p>
                          <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-medium mt-0.5">
                            {it.selectedColor && <span>Color: <strong>{it.selectedColor}</strong></span>}
                            {it.selectedColor && it.selectedSize && <span>•</span>}
                            {it.selectedSize && <span>Size: <strong>{it.selectedSize}</strong></span>}
                          </div>
                          <span className="text-[10px] font-semibold text-slate-500">Qty: {it.quantity} × {formatPrice(it.price)}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-black text-slate-900">
                          {formatPrice(it.price * it.quantity)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Price Breakdown */}
                <div className="mt-3 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="font-semibold text-slate-800">{formatPrice(confirmedOrder.pricing.subtotal)}</span>
                  </div>
                  {confirmedOrder.pricing.discount > 0 && (
                    <div className="flex justify-between text-emerald-600 font-semibold">
                      <span>Discount</span>
                      <span>-{formatPrice(confirmedOrder.pricing.discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Shipping</span>
                    <span className="font-semibold text-slate-800">
                      {confirmedOrder.pricing.shippingCost === 0 ? "FREE" : formatPrice(confirmedOrder.pricing.shippingCost)}
                    </span>
                  </div>
                  {(confirmedOrder.pricing.codHandlingFee || 0) > 0 && (
                    <div className="flex justify-between">
                      <span>COD Handling Fee</span>
                      <span className="font-semibold text-slate-800">+{formatPrice(confirmedOrder.pricing.codHandlingFee!)}</span>
                    </div>
                  )}
                  {confirmedOrder.pricing.isGstExclusive && (confirmedOrder.pricing.tax || 0) > 0 && (
                    <div className="flex justify-between">
                      <span>GST ({confirmedOrder.pricing.taxRateLabel || "GST"})</span>
                      <span className="font-semibold text-slate-800">+{formatPrice(confirmedOrder.pricing.tax!)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-black text-slate-900 pt-2 border-t border-slate-100">
                    <span>Total Paid</span>
                    <span>{formatPrice(confirmedOrder.pricing.total)}</span>
                  </div>
                </div>
              </div>
            )}
            
            {showRegisterForm && (didAuthInPostCheckout || !user) && formData.email && (
              <PostCheckoutRegisterForm
                email={formData.email}
                name={formData.name || ""}
                phone={formData.phone || confirmedOrder?.shippingAddress?.phone}
                countryCode={formData.countryCode}
                orderNumber={generatedOrderNumber || orderIdParam || confirmedOrder?.orderNumber || ""}
                guestToken={guestTokenParam || confirmedGuestToken || confirmedOrder?.guestOrderToken || ""}
                shippingAddress={formData.address ? {
                  street: formData.address,
                  city: formData.city,
                  state: formData.state,
                  pincode: formData.pinCode,
                  country: formData.country || "India",
                  isDefault: true,
                } : undefined}
                onAuthStart={() => setDidAuthInPostCheckout(true)}
                onAuthError={() => setDidAuthInPostCheckout(false)}
              />
            )}
            
            <div className="flex flex-col sm:flex-row items-center gap-3 mt-4 w-full">
              <Link
                href="/products"
                className="w-full sm:flex-1 bg-banner hover:bg-[#e8451c] text-white font-bold tracking-wider text-xs uppercase py-3 rounded-lg transition-colors text-center shadow-xs"
              >
                CONTINUE SHOPPING
              </Link>
              {user && (
                <Link
                  href="/account/orders"
                  className="w-full sm:flex-1 bg-neutral-900 hover:bg-black text-white font-bold tracking-wider text-xs uppercase py-3 rounded-lg transition-colors text-center shadow-xs"
                >
                  VIEW ORDER HISTORY
                </Link>
              )}
            </div>
          </div>
        ) : (
          /* ========================================================================= */
          /* SCREENS 1 & 2: 2-STEP CHECKOUT FLOW */
          /* ========================================================================= */
          <>
            {/* Mobile Collapsible Order Summary Bar */}
            <div className="lg:hidden mb-3.5">
              <div className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setIsMobileSummaryOpen((prev) => !prev)}
                  aria-expanded={isMobileSummaryOpen}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer active:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 flex items-center justify-center shrink-0">
                      <ShoppingBagIcon className="w-4 h-4 stroke-[2]" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 tracking-tight">
                          Order Summary
                        </span>
                        <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                          {totalItemCount} {totalItemCount === 1 ? "item" : "items"}
                        </span>
                      </div>
                      <span className="text-[11px] font-medium text-slate-500 flex items-center gap-1 mt-0.5">
                        {isMobileSummaryOpen ? "Hide details & promo" : appliedCoupon ? `Coupon ${appliedCoupon.code} applied • View details` : "View items & apply promo"}
                        {isMobileSummaryOpen ? (
                          <ChevronUpIcon className="w-3.5 h-3.5 stroke-[2.2]" />
                        ) : (
                          <ChevronDownIcon className="w-3.5 h-3.5 stroke-[2.2]" />
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-base font-black text-slate-900 tracking-tight">
                      {formatPrice(total)}
                    </span>
                  </div>
                </button>

                {isMobileSummaryOpen && (
                  <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100 animate-in fade-in duration-150">
                    {renderOrderSummaryDetails()}
                  </div>
                )}
              </div>
            </div>

            {/* Two Column Layout */}
            <div className="flex flex-col lg:flex-row gap-4 lg:gap-10 items-start">
              
              {/* Left Column: Form Steps */}
              <div className="w-full lg:w-[62%]">
                
                {/* Stepper Progress Bar - Moved inside left column to save vertical space */}
                <CheckoutStepper 
                  currentStep={currentStep} 
                  setCurrentStep={setCurrentStep as (step: 1 | 2) => void} 
                  validateStep1={validateStep1} 
                  validateStep2={validateStep2}
                />
                
                {/* ------------------------------------------------------------- */}
                {/* STEP 1: DETAILS & SHIPPING (Contact Info + Delivery Address)   */}
                {/* ------------------------------------------------------------- */}
                {currentStep === 1 && (
                  <CheckoutShippingDelivery
                    formData={formData}
                    handleInputChange={handleInputChange}
                    setErrorMessage={setErrorMessage}
                    errorMessage={errorMessage}
                    fieldErrors={fieldErrors}
                    setFieldErrors={setFieldErrors}
                    setCurrentStep={setCurrentStep as (step: 1 | 2) => void}
                    handleContinueToPayment={handleContinueToPayment}
                    shippingCost={shippingCost}
                    baseShippingFee={baseShippingFee}
                    freeShippingThreshold={freeThreshold}
                    hasItemSpecificShipping={hasHeavyItemSurcharge}
                    qualifiesForFreeShipping={qualifiesForFreeShipping}
                    savedAddresses={effectiveAddresses}
                    selectedAddressId={selectedAddressId}
                    onSelectAddress={setSelectedAddressId}
                    showAddressForm={showAddressForm}
                    onToggleAddressForm={handleToggleAddressForm}
                    isAddingAddress={isAddingAddress || isUpdatingAddress}
                    onDeleteAddress={handleDeleteAddress}
                    onSetDefaultAddress={handleSetDefaultAddress}
                    settingDefaultAddressId={settingDefaultAddressId}
                    editingAddressId={editingAddressId}
                    setEditingAddressId={setEditingAddressId}
                    cartWeightKg={cartWeightKg}
                    setIsCodAvailable={setIsCodAvailable}
                    total={total}
                  />
                )}

                {/* ------------------------------------------------------------- */}
                {/* STEP 2: PAYMENT METHOD */}
                {/* ------------------------------------------------------------- */}
                {currentStep === 2 && (
                  <CheckoutPaymentStep
                    generatedOrderNumber={generatedOrderNumber}
                    orderReference={activeOrderIdParam || recoveredOrderId || undefined}
                    paymentOption={paymentOption}
                    setPaymentOption={setPaymentOption}
                    setCurrentStep={setCurrentStep as (step: 1 | 2) => void}
                    handleAgreeToPay={handleAgreeToPay}
                    onPreOrderCreate={handleCreateOrderForGooglePay}
                    onVerifiedSuccess={handleVerifiedSuccess}
                    onDismissNotice={handleDismissPaymentNotice}
                    onResolvedCancelled={(ordNum, reason) => {
                      setResolvedFailureReason(reason);
                      if (ordNum) setGeneratedOrderNumber(ordNum);
                      setVerificationPhase("cancelled");
                      if (typeof window !== "undefined") {
                        window.history.replaceState(
                          null,
                          "",
                          ordNum ? `/checkout?cancelled=true&orderId=${encodeURIComponent(ordNum)}` : "/checkout?cancelled=true"
                        );
                      }
                    }}
                    onResolvedNotInitiated={handleDismissPaymentNotice}
                    isProcessing={isProcessing || isPlacingOrder}
                    isRedirecting={isRedirectingToGateway}
                    isFailedParam={activeIsFailedParam || verificationPhase === "failed"}
                    isCancelledParam={activeIsCancelledParam || verificationPhase === "cancelled"}
                    isPendingParam={activeIsPendingUrlParam || verificationPhase === "pending_timeout"}
                    skipAutoVerify={verificationPhase === "failed" || verificationPhase === "pending_timeout"}
                    failureReason={resolvedFailureReason}
                    shippingAddressSummary={
                      effectiveAddresses.find((a) => (a.id || String((a as any)._id)) === selectedAddressId)
                        ? (() => {
                            const a = effectiveAddresses.find((a) => (a.id || String((a as any)._id)) === selectedAddressId)!;
                            return `${a.street}, ${a.city}, ${a.state} - ${a.pincode}`;
                          })()
                        : formData.address
                        ? `${formData.address}, ${formData.city}, ${formData.state} - ${formData.pinCode}`
                        : ""
                    }
                    isCodAvailable={isCodAvailable}
                    total={total}
                    codHandlingFeePreview={codHandlingFeePreview}
                  />
                )}

                {/* Mobile Trust Badges Footer */}
                <div className="lg:hidden mt-4 flex items-center justify-center gap-2.5 py-2 px-3 rounded-lg bg-white border border-slate-200/80 text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                  <span className="flex items-center gap-1.5"><ShieldCheckIcon className="w-3.5 h-3.5 text-emerald-600"/> Secure Checkout</span>
                  <span>•</span>
                  <span className="flex items-center gap-1.5"><LockClosedIcon className="w-3.5 h-3.5 text-slate-600"/> 256-Bit Encrypted</span>
                </div>

              </div>

              {/* Right Column: ORDER SUMMARY (Sticky on desktop) */}
              <div className="hidden lg:block w-full lg:w-[38%] lg:sticky lg:top-3 z-20">
                <div className="flex flex-col bg-white border border-slate-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.04)] rounded-2xl p-4 lg:max-h-[calc(100vh-1.5rem)] overflow-y-auto custom-scrollbar">
                  
                  {/* Heading */}
                  <div className="flex items-center justify-between mb-2.5">
                    <h2 className="font-sans font-bold text-sm sm:text-base text-slate-900 tracking-tight">
                      Order Summary
                    </h2>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {totalItemCount} {totalItemCount === 1 ? "item" : "items"}
                    </span>
                  </div>

                  {renderOrderSummaryDetails()}

                  {/* Desktop Step 2 Place Order Button - positioned directly below Total in Order Summary */}
                  {currentStep === 2 && (
                    <div className="hidden lg:flex flex-col gap-1.5 mt-3">
                      {isCodWithAdvance && (
                        <div className="px-2.5 py-1.5 bg-slate-100 border border-slate-200 rounded-lg text-[10.5px] leading-tight text-slate-700 flex items-center justify-between gap-1">
                          <span className="truncate">
                            Requires <strong className="font-bold text-slate-900">{settings?.codPartialPaymentType === "fixed" ? `₹${Number(settings?.codPartialPaymentValue || 0).toLocaleString("en-IN")}` : `${settings?.codPartialPaymentValue ?? 10}%`} advance</strong> via PayU
                          </span>
                          <span className="text-[10px] text-slate-700 font-bold uppercase shrink-0">PayU</span>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={handleAgreeToPay}
                        disabled={isProcessing || isPlacingOrder || isRedirectingToGateway || !paymentOption}
                        className="w-full bg-banner hover:bg-[#e8451c] text-white font-bold tracking-wider text-xs uppercase py-3.5 px-5 rounded-lg transition-colors disabled:opacity-75 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {isProcessing || isPlacingOrder || isRedirectingToGateway ? (
                          <>
                            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            <span>
                              {isRedirectingToGateway
                                ? getGatewayRedirectLabel(paymentOption)
                                : "PROCESSING ORDER..."}
                            </span>
                          </>
                        ) : isCodWithAdvance && advanceAmount > 0 ? (
                          `PAY ₹${advanceAmount.toLocaleString("en-IN")} ADVANCE`
                        ) : (
                          "PLACE ORDER"
                        )}
                      </button>

                      {isRedirectingToGateway && (
                        <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1.5 text-center font-medium">
                          Connecting securely to payment gateway. Please wait and do not refresh or press back.
                        </p>
                      )}

                      <p className="text-[9.5px] text-slate-400 text-center font-medium">
                        By placing your order, you agree to Store4Riders{" "}
                        <Link
                          href="/store4riders-conditions-of-use-and-sale"
                          target="_blank"
                          className="underline hover:text-slate-600 font-semibold"
                        >
                          Terms &amp; Conditions
                        </Link>
                        .
                      </p>
                    </div>
                  )}

                  {/* Trust Badges */}
                  <div className="flex items-center justify-center gap-2.5 mt-3 py-1.5 px-3 rounded-lg bg-slate-50 border border-slate-200/70 text-[9.5px] text-slate-500 font-bold uppercase tracking-wider">
                    <span className="flex items-center gap-1.5"><ShieldCheckIcon className="w-3.5 h-3.5 text-emerald-600"/> Secure Checkout</span>
                    <span>•</span>
                    <span className="flex items-center gap-1.5"><LockClosedIcon className="w-3.5 h-3.5 text-slate-600"/> 256-Bit Encrypted</span>
                  </div>

                </div>
              </div>

            </div>
          </>
        )}

      </main>

      {/* Direct UPI / Google Pay Modal */}
      <DirectUpiModal
        isOpen={upiModalData.isOpen}
        onClose={() => {
          clearPendingPaymentOrder();
          setUpiModalData((prev) => ({ ...prev, isOpen: false }));
        }}
        orderNumber={upiModalData.orderNumber}
        amount={upiModalData.amount}
        upiUri={upiModalData.upiUri}
        payeeName={upiModalData.payeeName}
        payeeVpa={upiModalData.payeeVpa}
        onSuccess={handleUpiSuccess}
      />

      <ConfirmModal
        state={confirmState}
        isLoading={isConfirmLoading}
        onClose={closeConfirm}
        onConfirm={handleConfirm}
      />

      {/* Global Footer */}
      <div className="hidden lg:block">
        <Footer />
      </div>

    </div>
  );
};



