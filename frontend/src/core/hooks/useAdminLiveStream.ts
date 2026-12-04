"use client";

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/useAuthStore";
import { isTokenExpiringSoon, refreshAccessToken } from "@/core/api/client";
import { toast } from "sonner";

interface AdminLiveEvent {
  type: string;
  payload: any;
  timestamp: number;
}

/**
 * Enterprise Real-Time Live Stream Hook for Store4Riders Admin
 * Subscribes to Server-Sent Events (SSE) from the backend.
 * Provides instant event-driven table/KPI invalidations with ZERO idle database queries.
 * Handles automatic reconnection, Page Visibility re-sync, and offline grace.
 */
export function useAdminLiveStream() {
  const queryClient = useQueryClient();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // Only establish connection for authenticated staff/admin roles
    const role = user?.role;
    const isStaff = [
      "super_admin",
      "admin",
      "superadmin",
      "manager",
      "staff",
      "logistic",
      "order_manager",
      "customer_care",
      "customer_support",
      "product_manager",
      "marketing_manager",
    ].includes(role || "");
    if (!isStaff) return;

    const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
    let isMounted = true;
    let lastConnectAttemptAt = 0;
    let reconnectAttempt = 0;

    const scheduleReconnect = (delayMs?: number, forceRefresh = false) => {
      if (!isMounted || reconnectTimeoutRef.current) return;
      const backoffMs = delayMs ?? Math.min(30000, 5000 * Math.pow(2, Math.min(reconnectAttempt, 3)));
      reconnectAttempt += 1;
      reconnectTimeoutRef.current = setTimeout(() => {
        reconnectTimeoutRef.current = null;
        void connect(forceRefresh);
      }, backoffMs);
    };

    const connect = async (forceRefresh = false) => {
      if (!isMounted) return;

      const {
        isAuthenticated,
        token: currentToken,
        lastTokenRefreshAt,
      } = useAuthStore.getState();

      if (!isAuthenticated) return;

      let activeToken = currentToken;
      if (forceRefresh || !currentToken || isTokenExpiringSoon(currentToken, lastTokenRefreshAt)) {
        try {
          activeToken = await refreshAccessToken("admin");
        } catch {
          // If session expired (401/403), refreshAccessToken logs out and stops reconnection
          if (useAuthStore.getState().isAuthenticated) {
            scheduleReconnect(undefined, false);
          }
          return;
        }
      }

      if (!isMounted || !useAuthStore.getState().isAuthenticated) return;

      // Clean up any stale connection
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }

      lastConnectAttemptAt = Date.now();
      const streamUrl = `${API_URL}/admin/stream${activeToken ? `?token=${encodeURIComponent(activeToken)}` : ""}`;

      try {
        const es = new EventSource(streamUrl, { withCredentials: true });
        eventSourceRef.current = es;

        const handleEvent = (event: MessageEvent) => {
          try {
            const data: AdminLiveEvent = JSON.parse(event.data);

            switch (data.type) {
              case "ORDER_CREATED":
                queryClient.invalidateQueries({ queryKey: ["admin", "recent-orders"] });
                queryClient.invalidateQueries({ queryKey: ["admin", "stats"] });
                queryClient.invalidateQueries({ queryKey: ["admin", "revenue-chart"] });
                queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
                queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
                if (data.payload?.orderNumber) {
                  toast.success(`New Order: #${data.payload.orderNumber}`, {
                    description: data.payload?.paymentMethod ? `Payment: ${String(data.payload.paymentMethod).toUpperCase()}` : undefined,
                  });
                }
                break;

              case "ORDER_UPDATED":
              case "ORDER_STATUS_CHANGED":
                queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
                queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
                queryClient.invalidateQueries({ queryKey: ["admin-orders-counts"] });
                if (data.payload?.orderId) {
                  queryClient.invalidateQueries({ queryKey: ["admin-order", String(data.payload.orderId)] });
                }
                queryClient.invalidateQueries({ queryKey: ["admin", "recent-orders"] });
                queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
                queryClient.invalidateQueries({ queryKey: ["admin", "stats"] });
                queryClient.invalidateQueries({ queryKey: ["admin", "revenue-chart"] });
                break;

              case "SHIPMENT_CREATED":
              case "SHIPMENT_UPDATED": {
                queryClient.invalidateQueries({ queryKey: ["admin", "shipments"] });
                queryClient.invalidateQueries({ queryKey: ["admin", "logistics-stats"] });
                queryClient.invalidateQueries({ queryKey: ["admin", "stats"] });
                queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
                if (data.payload?.orderId) {
                  queryClient.invalidateQueries({ queryKey: ["admin-order", String(data.payload.orderId)] });
                  queryClient.invalidateQueries({ queryKey: ["shipments", "order", String(data.payload.orderId)] });
                }
                const shipSt = String(data.payload?.status || "").toUpperCase();
                if (shipSt.startsWith("RTO_") || shipSt === "NDR") {
                  toast.warning(
                    shipSt === "NDR" ? "Delivery Failed (NDR)" : `Return Alert: ${shipSt.replace(/_/g, " ")}`,
                    {
                      description: `AWB: ${data.payload?.awb || "N/A"} (${data.payload?.courierName || "Courier"})`,
                    }
                  );
                } else if (shipSt === "DELIVERED") {
                  toast.success("Shipment Delivered", {
                    description: `AWB: ${data.payload?.awb || "N/A"} (${data.payload?.courierName || "Courier"})`,
                  });
                } else if (data.payload?.awb) {
                  toast.info(
                    data.type === "SHIPMENT_CREATED"
                      ? "Shipment Dispatched"
                      : `Shipment Update: ${shipSt ? shipSt.replace(/_/g, " ") : "Updated"}`,
                    {
                      description: `AWB: ${data.payload.awb} (${data.payload.courierName || "Courier"})`,
                    }
                  );
                }
                break;
              }

              case "DASHBOARD_REFRESH":
                queryClient.invalidateQueries({ queryKey: ["admin"] });
                break;
            }
          } catch {
            // Ignore keep-alive or ping comments
          }
        };

        es.addEventListener("ORDER_CREATED", handleEvent);
        es.addEventListener("ORDER_UPDATED", handleEvent);
        es.addEventListener("ORDER_STATUS_CHANGED", handleEvent);
        es.addEventListener("SHIPMENT_CREATED", handleEvent);
        es.addEventListener("SHIPMENT_UPDATED", handleEvent);
        es.addEventListener("DASHBOARD_REFRESH", handleEvent);

        es.onopen = () => {
          reconnectAttempt = 0;
        };

        es.onerror = () => {
          if (es.readyState === EventSource.CLOSED) {
            es.close();
            eventSourceRef.current = null;
            // If connection failed quickly (e.g. expired JWT returning 401), force token refresh on retry (rate-guarded)
            const lastRefreshAt = useAuthStore.getState().lastTokenRefreshAt || 0;
            const failedQuickly = Date.now() - lastConnectAttemptAt < 15000 && Date.now() - lastRefreshAt > 20000;
            scheduleReconnect(undefined, failedQuickly);
          }
        };
      } catch {
        // Safe degrade if browser environment lacks EventSource
      }
    };

    void connect(false);

    // Reconnect/re-sync when merchant switches back to the tab
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        if (!eventSourceRef.current || eventSourceRef.current.readyState === EventSource.CLOSED) {
          void connect(false);
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      isMounted = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [isAuthenticated, user?.role, queryClient]);
}
