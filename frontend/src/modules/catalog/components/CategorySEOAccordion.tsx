"use client";

import React, { useState, useEffect } from "react";
import { ChevronDownIcon } from "@heroicons/react/24/solid";
import { useRouter } from "next/navigation";
import { cleanRichContent, stripHtml, handleRichTextClick } from "@/core/utils/cleanRichContent";

export interface AccordionItem {
  id: string;
  title: string | React.ReactNode;
  content: string | React.ReactNode;
  className?: string;
}

interface CategorySEOAccordionProps {
  categoryName?: string;
  items?: AccordionItem[];
  enableFaqSchema?: boolean;
}

export const CategorySEOAccordion: React.FC<CategorySEOAccordionProps> = ({
  categoryName = "Riding Gloves",
  items,
  enableFaqSchema = false,
}) => {
  const router = useRouter();
  // Store open state per panel; default first panel closed
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});

  // Handle deep linking for SEO: Expand accordion if URL has matching hash
  useEffect(() => {
    if (typeof window !== "undefined" && items && items.length > 0) {
      const hash = window.location.hash.replace("#", "");
      if (hash && items.some((item) => item.id === hash)) {
        setOpenIds((prev) => ({ ...prev, [hash]: true }));
        // Slight delay to allow smooth scrolling after rendering
        setTimeout(() => {
          const element = document.getElementById(hash);
          if (element) {
            element.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }, 150);
      }
    }
  }, [items]);

  const togglePanel = (id: string) => {
    setOpenIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  // Clean string accordion bodies once when items change instead of every render
  const cleanedItems = React.useMemo(
    () =>
      (items || []).map((item) => ({
        item,
        isStringContent: typeof item.content === "string",
        cleanedHtml:
          typeof item.content === "string"
            ? cleanRichContent(item.content as string, { preserveFaqs: true })
            : null,
      })),
    [items]
  );

  // Structured Data (JSON-LD FAQPage for Google Search bot indexing)
  const faqSchema = React.useMemo(() => {
    if (!enableFaqSchema || !items || items.length === 0) return null;
    return {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: items.map((item) => ({
        "@type": "Question",
        name: typeof item.title === "string" ? item.title : "Store Reviews",
        acceptedAnswer: {
          "@type": "Answer",
          text: typeof item.content === "string" ? stripHtml(item.content) : (typeof item.title === "string" ? item.title : "Store Reviews"),
        },
      })),
    };
  }, [enableFaqSchema, items]);

  if (!items || items.length === 0) {
    return null;
  }

  return (
    <section className="w-full my-3" aria-label={`${categoryName} Information`}>
      {/* 1. Googlebot JSON-LD Structured Data Schema */}
      {enableFaqSchema && faqSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
        />
      )}

      {/* 2. SEO-Friendly Accordion Panels */}
      <div className="flex flex-col gap-2">
        {cleanedItems.map(({ item, isStringContent, cleanedHtml }) => {
          const isOpen = !!openIds[item.id];

          return (
            <div
              key={item.id}
              className={`border border-neutral-200/90 rounded-lg overflow-hidden bg-white shadow-xs transition-colors duration-200 ${item.className || ""}`}
            >
              {/* Accordion Header - Semantic HTML with unique IDs for anchor linking */}
              <h3 id={item.id} className="m-0">
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={() => togglePanel(item.id)}
                  aria-expanded={isOpen}
                  aria-controls={`accordion-content-${item.id}`}
                  className="w-full py-3 px-4 sm:py-4 sm:px-5 flex items-center justify-between text-left gap-3 bg-neutral-50/70 hover:bg-neutral-100/70 transition-colors cursor-pointer select-none"
                >
                  <span className="text-sm sm:text-base font-bold text-neutral-900 tracking-tight flex items-center gap-2">
                    {item.title}
                  </span>
                  <ChevronDownIcon
                    className={`w-4 h-4 sm:w-5 sm:h-5 text-neutral-700 shrink-0 transition-transform duration-300 ${
                      isOpen ? "rotate-180" : "rotate-0"
                    }`}
                  />
                </button>
              </h3>

              {/* 
                CRITICAL SEO RULE:
                Content is ALWAYS present in the DOM for search bot indexing!
                Never unmount with {isOpen && ...}.
                We toggle via CSS grid rows for 100% smooth animation.
              */}
              <div
                id={`accordion-content-${item.id}`}
                role="region"
                aria-labelledby={item.id}
                className={`grid transition-all duration-300 ease-in-out ${
                  isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                }`}
              >
                <div className="overflow-hidden w-full max-w-full">
                  <div
                    onClick={(e) => isStringContent && handleRichTextClick(e, router)}
                    className={
                      isStringContent
                        ? "text-sm text-left text-neutral-700 leading-relaxed font-sans border-t border-neutral-200 p-3 sm:p-5 break-words overflow-x-hidden w-full max-w-full prose prose-sm prose-neutral prose-p:text-left prose-a:text-blue-600 hover:prose-a:text-blue-800 prose-a:underline prose-a:font-medium prose-table:w-full prose-table:table-fixed prose-table:border-collapse"
                        : "border-t border-neutral-200 p-3 sm:p-5 w-full overflow-x-hidden"
                    }
                  >
                    {isStringContent ? (
                      <div dangerouslySetInnerHTML={{ __html: cleanedHtml || "" }} />
                    ) : (
                      item.content
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default CategorySEOAccordion;
