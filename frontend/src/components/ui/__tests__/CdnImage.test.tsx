import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CdnImage } from "../CdnImage";

vi.mock("next/image", () => ({
  default: ({ alt, src, onError }: { alt: string; src: string; onError?: (e: unknown) => void }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} onError={onError} />
  ),
}));

describe("CdnImage — S3/CloudFront Normalization & Resilient Fallbacks", () => {
  it("routes direct S3 /uploads/* URLs (403 on ap-south-2) through CloudFront CDN", () => {
    render(
      <CdnImage
        src="https://store4riders.s3.ap-south-2.amazonaws.com/uploads/1797834448022-MX436-PIONEER-II-RALLY-MATT-GRAY-BLACK-06.webp"
        alt="LS2 MX436 Pioneer II Rally Matt Adventure Helmet"
        fill
      />
    );

    const img = screen.getByAltText("LS2 MX436 Pioneer II Rally Matt Adventure Helmet") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797834448022-MX436-PIONEER-II-RALLY-MATT-GRAY-BLACK-06.webp?v=2"
    );
  });

  it("routes legacy store4riders-media /uploads/* URLs through CloudFront CDN", () => {
    render(
      <CdnImage
        src="https://store4riders-media.s3.ap-south-1.amazonaws.com/uploads/1797297097241-riding_pants.webp"
        alt="Riding Pants"
        fill
      />
    );

    const img = screen.getByAltText("Riding Pants") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797297097241-riding_pants.webp?v=2"
    );
  });

  it("serves CloudFront WebP for catalog/product S3 URLs and falls back cleanly on error", () => {
    const onError = vi.fn();
    render(
      <CdnImage
        src="https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/m/a/maddog.jpg"
        alt="MadDog Light"
        fill
        onError={onError}
      />
    );

    const img = screen.getByAltText("MadDog Light") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/m/a/maddog.webp"
    );

    fireEvent.error(img);
    expect(img.getAttribute("src")).toBe(
      "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/m/a/maddog.jpg"
    );
    expect(onError).not.toHaveBeenCalled();

    fireEvent.error(img);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("leaves presigned URLs, external vendor CDNs, and local paths untouched", () => {
    const presigned =
      "https://store4riders-media.s3.ap-south-1.amazonaws.com/uploads/test.webp?X-Amz-Signature=deadbeef";
    const vendor =
      "https://d32yu5nuptb5qv.cloudfront.net/products/SCX-1/original/product_1752415144_7809344.webp";

    const { rerender } = render(<CdnImage src={presigned} alt="Asset" fill />);
    expect(screen.getByAltText("Asset").getAttribute("src")).toBe(presigned);

    rerender(<CdnImage src={vendor} alt="Asset" fill />);
    expect(screen.getByAltText("Asset").getAttribute("src")).toBe(vendor);

    rerender(<CdnImage src="/helmetcat.jpg" alt="Asset" fill />);
    expect(screen.getByAltText("Asset").getAttribute("src")).toBe("/helmetcat.jpg");
  });
});
