import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useStoreReviews } from "@/core/hooks/useStoreReviews";
import { apiClient } from "@/core/api/client";
import { TestimonialsSection } from "../TestimonialsSection";

describe("Homepage Store Reviews Randomization", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("refetches fresh random reviews from /reviews/store on mount even when hydrated with SSR initialData", async () => {
    const ssrReview = {
      _id: "ssr-rev-1",
      author: "SSR Customer",
      rating: 5,
      date: "1 month ago",
      text: "Initial SSR review text",
    };

    const freshRandomReview = {
      _id: "fresh-rev-2",
      author: "Fresh Random Customer",
      rating: 5,
      date: "2 days ago",
      text: "Fresh randomized review text",
    };

    const getSpy = vi.spyOn(apiClient, "get").mockResolvedValue({
      data: { success: true, data: [freshRandomReview] },
    } as any);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(
      () =>
        useStoreReviews({
          random: true,
          limit: 10,
          initialData: [ssrReview],
          refetchOnMount: "always",
        }),
      { wrapper }
    );

    // Synchronously hydrates with SSR initialData before fresh client fetch completes
    expect(result.current.data?.pages[0].data[0]._id).toBe("ssr-rev-1");

    await waitFor(() => {
      expect(result.current.data?.pages[0].data[0]._id).toBe("fresh-rev-2");
    });

    expect(getSpy).toHaveBeenCalledWith("/reviews/store?random=true&limit=10");
  });

  it("uses no-store when falling back to /api/reviews/store proxy", async () => {
    vi.spyOn(apiClient, "get").mockRejectedValue(new Error("Network failure"));
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      json: async () => ({
        success: true,
        data: [
          {
            _id: "proxy-rev-1",
            author: "Proxy Customer",
            rating: 5,
            date: "today",
            text: "Loaded via proxy",
          },
        ],
      }),
    } as any);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(
      () =>
        useStoreReviews({
          random: true,
          limit: 10,
          refetchOnMount: "always",
        }),
      { wrapper }
    );

    await waitFor(() => {
      expect(result.current.data?.pages[0].data[0]._id).toBe("proxy-rev-1");
    });

    expect(fetchSpy).toHaveBeenCalledWith("/api/reviews/store?random=true&limit=10", {
      cache: "no-store",
    });
  });

  it("updates rendered testimonials when new randomized reviews arrive", () => {
    const { rerender } = render(<TestimonialsSection testimonials={[]} />);
    expect(screen.queryByText("WHAT CUSTOMERS SAY ABOUT US")).not.toBeInTheDocument();

    rerender(
      <TestimonialsSection
        testimonials={[
          {
            id: "rev-a",
            authorName: "Rohan Sharma",
            date: "1 week ago",
            rating: 5,
            content: "Great riding jacket!",
            verified: true,
          },
        ]}
      />
    );

    expect(screen.getByText("WHAT CUSTOMERS SAY ABOUT US")).toBeInTheDocument();
    expect(screen.getByText("Rohan Sharma")).toBeInTheDocument();

    rerender(
      <TestimonialsSection
        testimonials={[
          {
            id: "rev-b",
            authorName: "Aarav Patil",
            date: "3 days ago",
            rating: 5,
            content: "Fast delivery and genuine helmet.",
            verified: true,
          },
        ]}
      />
    );

    expect(screen.getByText("Aarav Patil")).toBeInTheDocument();
    expect(screen.queryByText("Rohan Sharma")).not.toBeInTheDocument();
  });
});
