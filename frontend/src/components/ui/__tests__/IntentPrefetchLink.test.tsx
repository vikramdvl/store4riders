import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const linkPropsSpy = vi.fn();

vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, any>(function MockNextLink(
    { href, prefetch, children, ...rest },
    ref
  ) {
    linkPropsSpy({ href, prefetch });
    return (
      <a ref={ref} href={typeof href === "string" ? href : href?.pathname || ""} data-prefetch={String(prefetch)} {...rest}>
        {children}
      </a>
    );
  }),
}));

import { IntentPrefetchLink } from "../IntentPrefetchLink";

describe("IntentPrefetchLink", () => {
  beforeEach(() => {
    linkPropsSpy.mockClear();
  });

  it("keeps prefetch={false} on initial render and switches to true on hover (Desktop), touchStart (Android/iOS), or focus", () => {
    const onMouseEnter = vi.fn();
    const { rerender } = render(
      <IntentPrefetchLink href="/motorcycle-helmets" onMouseEnter={onMouseEnter}>
        Helmets
      </IntentPrefetchLink>
    );
    const hoverLink = screen.getByRole("link", { name: "Helmets" });
    expect(hoverLink).toHaveAttribute("data-prefetch", "false");

    fireEvent.mouseEnter(hoverLink);
    expect(onMouseEnter).toHaveBeenCalledTimes(1);
    expect(hoverLink).toHaveAttribute("data-prefetch", "true");

    rerender(
      <IntentPrefetchLink key="touch" href="/riding-gear/riding-gloves">
        Gloves
      </IntentPrefetchLink>
    );
    const touchLink = screen.getByRole("link", { name: "Gloves" });
    expect(touchLink).toHaveAttribute("data-prefetch", "false");
    fireEvent.touchStart(touchLink);
    expect(touchLink).toHaveAttribute("data-prefetch", "true");

    rerender(
      <IntentPrefetchLink key="focus" href="/riding-gear/riding-jackets">
        Jackets
      </IntentPrefetchLink>
    );
    const focusLink = screen.getByRole("link", { name: "Jackets" });
    expect(focusLink).toHaveAttribute("data-prefetch", "false");
    fireEvent.focus(focusLink);
    expect(focusLink).toHaveAttribute("data-prefetch", "true");
  });

  it("does not enable prefetch for external URLs or hash links", () => {
    render(
      <>
        <IntentPrefetchLink href="https://www.instagram.com/store4riders/">Insta</IntentPrefetchLink>
        <IntentPrefetchLink href="#section">Jump</IntentPrefetchLink>
        <IntentPrefetchLink href="//cdn.example.com/file">Proto</IntentPrefetchLink>
      </>
    );

    const insta = screen.getByRole("link", { name: "Insta" });
    const jump = screen.getByRole("link", { name: "Jump" });
    const proto = screen.getByRole("link", { name: "Proto" });

    fireEvent.mouseEnter(insta);
    fireEvent.touchStart(jump);
    fireEvent.focus(proto);

    expect(insta).toHaveAttribute("data-prefetch", "false");
    expect(jump).toHaveAttribute("data-prefetch", "false");
    expect(proto).toHaveAttribute("data-prefetch", "false");
  });
});
