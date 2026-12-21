import { describe, it, expect, vi, afterEach } from "vitest";
import {
  normalizeForCompare,
  detectImageColor,
  extractAngleNumber,
  deduplicateProductImages,
  buildVariantAltText,
  getCartItemImage,
  getProductThumbnailUrl,
  getProductCandidateImages,
  resolveMagentoMediaUrls,
  S3_MEDIA_BASE,
  isUtilityOrInfographicImage,
  isLifestyleOrBannerImage,
  getPreferredInStockColor,
  toCatalogCdnWebpUrl,
  preloadImageUrls,
  normalizeExternalImageUrl,
} from "../mediaUrlHelper";

describe("mediaUrlHelper - Enterprise Gallery & Color Swapping", () => {
  const colors = ["Black/Red", "Black/Orange", "Black/Green"];

  describe("normalizeForCompare", () => {
    it("strips slashes, spaces, hyphens and case for comparison", () => {
      expect(normalizeForCompare("Black/Red")).toBe("blackred");
      expect(normalizeForCompare("Black - Red")).toBe("blackred");
      expect(normalizeForCompare("black/flu. green")).toBe("blackflugreen");
    });
  });

  describe("detectImageColor", () => {
    it("detects colors with dash without spaces (Magento alt text)", () => {
      const img = {
        url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/p/apex-hunter-green-1_1.jpg",
        altText: "axor hunter helmet-Black/Green",
      };
      expect(detectImageColor(img, colors)).toBe("Black/Green");
    });

    it("detects colors with dash and spaces", () => {
      const img = {
        url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-apex-hunter-black-red-helmet_1.jpg",
        altText: "axor hunter helmet- Black/Red",
      };
      expect(detectImageColor(img, colors)).toBe("Black/Red");
    });

    it("detects colors from URL tokens when alt text is generic", () => {
      const img = {
        url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/p/apex-hunter-orange-4_1.jpg",
        altText: "Axor Hunter Matt Helmets",
      };
      expect(detectImageColor(img, colors)).toBe("Black/Orange");
    });

    it("returns null for generic common images without color cues", () => {
      const img = {
        url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-size-guide.jpg",
        altText: "Axor Hunter Matt Helmets - Size Guide",
      };
      expect(detectImageColor(img, colors)).toBeNull();
    });
  });

  describe("extractAngleNumber", () => {
    it("correctly identifies angles from Magento upload suffixes", () => {
      expect(extractAngleNumber("axor-apex-hunter-black-red-helmet_1.jpg")).toBe(1);
      expect(extractAngleNumber("axor-apex-hunter-black-red-helmet-1_1.jpg")).toBe(1);
      expect(extractAngleNumber("axor-apex-hunter-black-red-helmet_1_2.jpg")).toBe(1);
      expect(extractAngleNumber("axor-apex-hunter-black-red-helmet-2_1.jpg")).toBe(2);
      expect(extractAngleNumber("apex-hunter-green-8_6.jpg")).toBe(8);
      expect(extractAngleNumber("smk-twister_modular-helmet-_3_.jpg")).toBe(3);
    });
  });

  describe("deduplicateProductImages", () => {
    it("deduplicates identical angles and Magento duplicate uploads", () => {
      const rawImages = [
        // Green angles
        { url: "https://s3.aws.com/apex-hunter-green-1_1.jpg", altText: "axor hunter helmet-Black/Green" },
        { url: "https://s3.aws.com/apex-hunter-green-2_1.jpg", altText: "axor hunter helmet-Black/Green" },
        // Duplicate green angle 1
        { url: "https://s3.aws.com/apex-hunter-green-helmet_1_1.jpg", altText: "Axor Hunter Matt Helmets - Black/Green" },

        // Red angles
        { url: "https://s3.aws.com/axor-apex-hunter-black-red-helmet_1.jpg", altText: "axor hunter helmet- Black/Red" },
        // Duplicate red angle 1
        { url: "https://s3.aws.com/axor-apex-hunter-black-red-helmet-1_1.jpg", altText: "axor hunter helmet-Black/Red" },
        // Another duplicate red angle 1
        { url: "https://s3.aws.com/axor-apex-hunter-black-red-helmet_1_2.jpg", altText: "Axor Hunter Matt Helmets - Black/Red" },
        { url: "https://s3.aws.com/axor-apex-hunter-black-red-helmet-2_1.jpg", altText: "axor hunter helmet-Black/Red" },

        // Common image
        { url: "https://s3.aws.com/axor-ece-certification.jpg", altText: "ECE 22.06 Certified" },
      ];

      const deduped = deduplicateProductImages(rawImages, colors, "Axor Hunter Matt Helmets");

      // Expect exactly 1 of Green angle 1, 1 of Green angle 2
      const greenImages = deduped.filter((i) => i.detectedColor === "Black/Green");
      expect(greenImages).toHaveLength(2);
      expect(greenImages[0].angle).toBe(1);
      expect(greenImages[1].angle).toBe(2);

      // Expect exactly 1 of Red angle 1, 1 of Red angle 2
      const redImages = deduped.filter((i) => i.detectedColor === "Black/Red");
      expect(redImages).toHaveLength(2);
      expect(redImages[0].angle).toBe(1);
      expect(redImages[1].angle).toBe(2);

      // Common image preserved
      const commonImages = deduped.filter((i) => !i.detectedColor);
      expect(commonImages).toHaveLength(1);
      expect(commonImages[0].url).toContain("axor-ece-certification.jpg");
    });
  });

  describe("buildVariantAltText - Auto SEO Alt Text with Color & Size", () => {
    it("incorporates product name, color and size properly", () => {
      const alt = buildVariantAltText("Scoyco Riding Boots", "brown", "XS");
      expect(alt).toBe("Scoyco Riding Boots - brown (XS)");
    });

    it("handles standard/single-color products by omitting 'Standard' in alt text", () => {
      const alt = buildVariantAltText("Motul Chain Lube", "Standard", "400ml");
      expect(alt).toBe("Motul Chain Lube (400ml)");
    });

    it("handles missing size gracefully", () => {
      const alt = buildVariantAltText("Axor Apex Helmet", "Matte Black", "");
      expect(alt).toBe("Axor Apex Helmet - Matte Black");
    });

    it("defaults to 'Product' if product name is empty", () => {
      const alt = buildVariantAltText("", "brown", "S");
      expect(alt).toBe("Product - brown (S)");
    });
  });

  describe("getCartItemImage - Color & Variant Image Resolution", () => {
    it("returns explicit item image if present", () => {
      const item = {
        image: "https://store4riders.com/golden-helmet.jpg",
        product: {
          images: [{ url: "https://store4riders.com/yellow-helmet.jpg" }],
        },
      };
      expect(getCartItemImage(item)).toBe("https://store4riders.com/golden-helmet.jpg");
    });

    it("matches image by selectedColor from product.images if item.image is absent", () => {
      const item = {
        product: {
          selectedColor: "Golden",
          images: [
            { url: "https://store4riders.com/yellow-helmet.jpg", altText: "Test Helmet - Yellow" },
            { url: "https://store4riders.com/golden-helmet.jpg", altText: "Test Helmet - Golden" },
          ],
        },
      };
      expect(getCartItemImage(item)).toBe("https://store4riders.com/golden-helmet.jpg");
    });

    it("falls back to first image when no color matches", () => {
      const item = {
        product: {
          images: [
            { url: "https://store4riders.com/default-helmet.jpg", altText: "Test Helmet" },
          ],
        },
      };
      expect(getCartItemImage(item)).toBe("https://store4riders.com/default-helmet.jpg");
    });
  });

  describe("resolveMagentoMediaUrls - Rich Description & CMS Media URL Resolution", () => {
    it("resolves Magento {{media url=...}} directives with spaces to encoded S3 URLs", () => {
      const input = '<img src="{{media url="wysiwyg/Rynox product description photos/Rynox Urban X riding jacket Powertector Air-Tec Chest Protection.jpg"}}">';
      const output = resolveMagentoMediaUrls(input);
      expect(output).toContain("https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/Rynox%20product%20description%20photos/Rynox%20Urban%20X%20riding%20jacket%20Powertector%20Air-Tec%20Chest%20Protection.jpg");
    });

    it("fixes corrupted catalog/product/wysiwyg paths to valid wysiwyg paths on S3", () => {
      const input = '<img src="https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/wysiwyg/smk-twister-specification.JPG">';
      const output = resolveMagentoMediaUrls(input);
      expect(output).toBe('<img src="https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/smk-twister-specification.JPG">');
    });

    it("cleans &quot; and catalog/product corruption from imported paths", () => {
      const input = '<img src="https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/&quot;wysiwyg/PARANI-M10-_9_.jpg&quot;">';
      const output = resolveMagentoMediaUrls(input);
      expect(output).toBe('<img src="https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/PARANI-M10-_9_.jpg">');
    });

    it("redirects catalog/product/ description images without subfolder to wysiwyg", () => {
      const input = '<img src="https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/axor-apex-turbine-security.jpg">';
      const output = resolveMagentoMediaUrls(input);
      expect(output).toBe('<img src="https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/axor-apex-turbine-security.jpg">');
    });

    it("rewrites legacy mmpl.store4riders.com domain to active S3 bucket", () => {
      const input = '<img src=https://www.mmpl.store4riders.com/pub/media/SMK-Stellar-design-helmet-1.jpg />';
      const output = resolveMagentoMediaUrls(input);
      expect(output).toBe('<img src="https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/SMK-Stellar-design-helmet-1.jpg" />');
    });

    it("cleans CSV doubled quotes and resolves media tags", () => {
      const input = '<img src=""{{media url=""wysiwyg/smk-typhoon.jpg""}}"" width=""350"">';
      const output = resolveMagentoMediaUrls(input);
      expect(output).toBe('<img src="https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/smk-typhoon.jpg" width="350">');
    });

    it("decodes escaped HTML entities containing tags and resolves media inside", () => {
      const input = '&lt;p&gt;&lt;img src="{{media url=&quot;wysiwyg/test-chart.jpg&quot;}}" /&gt;&lt;/p&gt;';
      const output = resolveMagentoMediaUrls(input);
      expect(output).toBe('<p><img src="https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/test-chart.jpg" /></p>');
    });

    it("handles CSV quadruple quotes without creating empty src attribute", () => {
      const input = '<img style=""""float: left;"""" src=""""{{media url=""""wysiwyg/Rynox product description photos/Rynox Optimus Tank Bag_2024_size_chart.jpg""""}}"""" alt=""""Size Chart"""" width=""""544"""" height=""""725"""">';
      const output = resolveMagentoMediaUrls(input);
      expect(output).not.toContain('src=""');
      expect(output).toContain('src="https://store4riders.s3.ap-south-2.amazonaws.com/wysiwyg/Rynox%20product%20description%20photos/Rynox%20Optimus%20Tank%20Bag_2024_size_chart.jpg"');
      expect(output).toContain('alt="Size Chart"');
    });

    it("corrects 2-Shells.jpg to 2-Shells.png for Magento icon assets", () => {
      const input = '<img src="{{media url="wysiwyg/2-Shells.jpg"}}">';
      const output = resolveMagentoMediaUrls(input);
      expect(output).toContain("2-Shells.png");
    });

    it("resolves Magento magefan_blog URLs and directives to CloudFront WebP without prefixing wysiwyg/", () => {
      const input = `
        <img src="https://www.store4riders.com/media/magefan_blog/1 liners.jpg" alt="Helmet liner">
        <img src="{{media url="magefan_blog/motocycle-01.jpg"}}" alt="Motorcycle">
      `;
      const output = resolveMagentoMediaUrls(input);
      expect(output).toContain("https://d2zuvpvc0pfkya.cloudfront.net/magefan_blog/1%20liners.webp");
      expect(output).toContain("https://d2zuvpvc0pfkya.cloudfront.net/magefan_blog/motocycle-01.webp");
      expect(output).not.toContain("/wysiwyg/magefan_blog");
    });

    it("resolves Magento catalog/product/cache URLs inside blog posts to CloudFront WebP shard paths", () => {
      const input = '<img src="https://www.store4riders.com/media/catalog/product/cache/b8958a45423e3b20ccfd5339ad7730a0/s/m/smk-gullwing-kresto-black-green-matt_1.jpg" />';
      const output = resolveMagentoMediaUrls(input);
      expect(output).toBe('<img src="https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/s/m/smk-gullwing-kresto-black-green-matt_1.webp" />');
      // Remains idempotent on second pass
      expect(resolveMagentoMediaUrls(output)).toBe(output);
    });

    it("resolves lowercase wysiwyg/helmets.jpg to CloudFront wysiwyg/helmets.webp", () => {
      const input = '<img src="https://www.store4riders.com/media/wysiwyg/helmets.jpg" alt="Helmets">';
      const output = resolveMagentoMediaUrls(input);
      expect(output).toBe('<img src="https://d2zuvpvc0pfkya.cloudfront.net/wysiwyg/helmets.webp" alt="Helmets">');
    });
  });

  describe("getProductThumbnailUrl & getProductCandidateImages", () => {
    it("resolves preferredColor from colorImages map", () => {
      const product = {
        name: "Axor Saber Spark Helmet",
        colorImages: {
          "Black/Red": "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-saber-spark-helmet-black-red-_9__1.jpg",
          "Black/Grey": "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/s/a/saber-spark-helmet-black-grey-_9__1.jpg"
        },
        images: [
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-saber-spark-helmet-black-red-_9_.jpg" }
        ]
      };
      const url = getProductThumbnailUrl(product, "Black/Grey");
      expect(url).toBe("https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/s/a/saber-spark-helmet-black-grey-_9__1.jpg");
    });

    it("resolves primary thumbnail from product.thumbnail", () => {
      const product = {
        name: "Axor Saber Spark Helmet",
        thumbnail: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-saber-spark-helmet-black-red-_9_.jpg",
        images: []
      };
      const url = getProductThumbnailUrl(product);
      expect(url).toBe("https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-saber-spark-helmet-black-red-_9_.jpg");
    });

    it("resolves primary thumbnail from product.images[0] when thumbnail is missing", () => {
      const product = {
        name: "Axor Saber Spark Helmet",
        images: [
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-saber-spark-helmet-black-red-_9_.jpg" }
        ]
      };
      const url = getProductThumbnailUrl(product);
      expect(url).toBe("https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-saber-spark-helmet-black-red-_9_.jpg");
    });

    it("resolves from colorImages if images array is empty", () => {
      const product = {
        name: "Helmet",
        colorImages: {
          "Red": "https://store4riders.s3.ap-south-2.amazonaws.com/red.jpg"
        }
      };
      const url = getProductThumbnailUrl(product);
      expect(url).toBe("https://store4riders.s3.ap-south-2.amazonaws.com/red.jpg");
    });

    it("resolves from variants if images and colorImages are empty", () => {
      const product = {
        name: "Helmet",
        variants: [
          { sku: "H-1", imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/variant.jpg" }
        ]
      };
      const url = getProductThumbnailUrl(product);
      expect(url).toBe("https://store4riders.s3.ap-south-2.amazonaws.com/variant.jpg");
    });

    it("returns /no-image.svg when product has no images anywhere", () => {
      const product = { name: "No image product" };
      const url = getProductThumbnailUrl(product);
      expect(url).toBe("/no-image.svg");
    });

    it("collects distinct candidate images for fallback retry", () => {
      const product = {
        name: "Axor Saber Spark Helmet",
        thumbnail: "https://store4riders.s3.ap-south-2.amazonaws.com/thumb.jpg",
        images: [
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/img1.jpg" },
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/img2.jpg" }
        ],
        variants: [
          { imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/v1.jpg" }
        ]
      };
      const candidates = getProductCandidateImages(product);
      expect(candidates).toEqual([
        "https://store4riders.s3.ap-south-2.amazonaws.com/thumb.jpg",
        "https://store4riders.s3.ap-south-2.amazonaws.com/img1.jpg",
        "https://store4riders.s3.ap-south-2.amazonaws.com/img2.jpg",
        "https://store4riders.s3.ap-south-2.amazonaws.com/v1.jpg"
      ]);
    });

    it("skips safety certs and size charts when picking card thumbnail", () => {
      const productWithCertFirst = {
        name: "Axor Apex Helmet",
        images: [
          {
            url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-ece-dot-safety-certification.jpg",
            altText: "ECE 22.06 & DOT Certified Helmet - Matte Black EPS",
          },
          {
            url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-apex-helmet-photo-1.jpg",
            altText: "Axor Apex Helmet - Matte Black",
          },
        ],
      };
      // Must NOT select the safety certification graphic
      const url = getProductThumbnailUrl(productWithCertFirst);
      expect(url).toBe("https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/x/axor-apex-helmet-photo-1.jpg");
    });

    it("respects admin-selected Photo #1 (images[0]) as primary catalog thumbnail", () => {
      const productWithAdminPhotoFirst = {
        name: "Axor X-Cross X1 Off Road Helmet",
        images: [
          {
            url: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1793886456220-Axor%20X-Cross%20X1%20Off%20Road%20Helmet.webp",
            altText: "Axor X-Cross X1 Off Road Helmet Cover",
          },
          {
            url: "https://d2zuvpvc0pfkya.cloudfront.net/axor-xcross-x1-neon-yellow-blue-_1_.jpg",
            altText: "Axor X-Cross X1 Helmet - Neon Yellow Blue",
          },
        ],
      };
      // Must respect Photo #1 configured by admin
      const url = getProductThumbnailUrl(productWithAdminPhotoFirst);
      expect(url).toBe("https://d2zuvpvc0pfkya.cloudfront.net/uploads/1793886456220-Axor%20X-Cross%20X1%20Off%20Road%20Helmet.webp?v=2");
    });

    it("resolves exact multi-word/slash color (Black/Orange) without matching shorter Black key or spaced Black / Orange mismatch", () => {
      const productWithShorterBlackFirst = {
        name: "Rynox Stealth Evo 4S Riding Jacket",
        colorImages: {
          "Black": "https://store4riders.s3.ap-south-2.amazonaws.com/stealth-grey-olive.jpg",
          "Black / Orange": "https://store4riders.s3.ap-south-2.amazonaws.com/stealth-black-orange.jpg",
        },
        images: [
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/stealth-grey-olive.jpg", altText: "Rynox Stealth Evo 4S" },
        ],
      };

      expect(getProductThumbnailUrl(productWithShorterBlackFirst, "Black/Orange")).toBe(
        "https://store4riders.s3.ap-south-2.amazonaws.com/stealth-black-orange.jpg"
      );

      const productWithSkuVariant = {
        name: "Rynox Stealth Evo 4S Riding Jacket",
        variants: [
          { sku: "RYN-STEALTH-BLK-M", stock: 2, attributes: { color: "Black" }, imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/stealth-grey.jpg" },
          { sku: "RYN-STEALTH-BLKORG-S", stock: 2, attributes: { color: "Black/Orange" } },
        ],
        images: [
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/stealth-grey.jpg", altText: "Rynox Stealth Evo 4S" },
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/ryn_stealth_blkorg_1.jpg", altText: "Rynox Stealth Evo 4S" },
        ],
      };

      expect(getProductThumbnailUrl(productWithSkuVariant, "Black/Orange")).toBe(
        "https://store4riders.s3.ap-south-2.amazonaws.com/ryn_stealth_blkorg_1.jpg"
      );
    });
  });

  describe("isUtilityOrInfographicImage - Anti-Leak Protection", () => {
    it("correctly identifies safety badges, certifications, size charts and infographics", () => {
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/helmet-ece-22-06.jpg", altText: "Safety Cert" })).toBe(true);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/rynox-size-chart.jpg", altText: "Size Guide" })).toBe(true);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/warranty-badge.png", altText: "1 Year Warranty" })).toBe(true);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/features-diagram.jpg", altText: "Helmet Anatomy Features" })).toBe(true);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/dot-certified-isi.jpg", altText: "ISI Mark" })).toBe(true);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/wash-care-guide.jpg", altText: "Care instructions" })).toBe(true);
    });

    it("does not false-positive on real product images", () => {
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/axor-apex-hunter-black-red_1.jpg", altText: "Axor Apex Hunter - Black/Red" })).toBe(false);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/rynox-stealth-evo-3-jacket-black.jpg", altText: "Rynox Stealth Evo 3 Jacket" })).toBe(false);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/bobo-bm4-jaw-grip.jpg", altText: "BOBO BM4 Pro Jaw-Grip Motorcycle Mobile Mount" })).toBe(false);
      expect(isUtilityOrInfographicImage({ url: "/uploads/1796210458476-Rynox_Outlander_Pro_Jacket_-_CE_Certified_Class_AA.webp", altText: "Rynox Outlander Pro Jacket - CE Certified Class AA" })).toBe(false);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/t/r/travel-pant---black-dark-grey---ce-class-aa-certified-_1_.jpg", altText: "LS2 Travel Pants" })).toBe(false);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/a/m/amaroq-asphalt-riding-cargo-_1_.jpg", altText: "Amaroq Asphalt Riding Cargo with CE level 2 Armour" })).toBe(false);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/b/b/bbg-snell-retro-gloves-brown.jpg", altText: "Snell Retro by Biking Brotherhood Riding Gloves" })).toBe(false);
      expect(isUtilityOrInfographicImage({ url: "/catalog/product/w/a/waterbottleholder.jpg", altText: "Pro-Spec Easy Tag Base Mount with Bottle Holder" })).toBe(false);
    });

    it("does not misclassify Admin S3 /uploads/ product photos as lifestyle banners", () => {
      expect(
        isLifestyleOrBannerImage({
          url: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1795409565305-Axor_Agera_Rush_Full_Face_Helmet.webp",
          altText: "Axor Agera Rush Full Face Helmet",
        })
      ).toBe(false);
      expect(
        isLifestyleOrBannerImage({
          url: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/179500-action-shot-banner.webp",
          altText: "Lifestyle Banner",
        })
      ).toBe(true);
    });

    it("prevents safety images from being detected as color variants even if text mentions color", () => {
      const certImg = {
        url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/ece-safety-certification.jpg",
        altText: "ECE 22.06 Certified Helmet - Black/Red Inner Cushion",
      };
      // Even though alt text has 'Black/Red', detectImageColor must return null because it's a certification image!
      expect(detectImageColor(certImg, colors)).toBeNull();
    });
  });

  describe("getPreferredInStockColor - Exact Card and PDP Image Synchronization", () => {
    it("returns primary color matching thumbnail when all variants are out of stock (so card and PDP match)", () => {
      const product = {
        name: "Forma Ice Pro Boots",
        thumbnail: "https://store4riders.s3.ap-south-2.amazonaws.com/ice-pro-fl.yellow-1.jpg",
        images: [
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/ice-pro-fl.yellow-1.jpg", altText: "Forma Ice Pro - Flu. Yellow" },
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/ice-pro-black-1.jpg", altText: "Forma Ice Pro - Black" }
        ],
        variants: [
          { sku: "YL-40", stock: 0, attributes: { color: "Flu. Yellow" } },
          { sku: "BK-40", stock: 0, attributes: { color: "Black" } }
        ]
      };
      // Primary image represents Flu. Yellow. Even with 0 stock, must return Flu. Yellow so card and PDP show same boot
      expect(getPreferredInStockColor(product)).toBe("Flu. Yellow");
    });

    it("returns in-stock color when primary color is out of stock", () => {
      const product = {
        name: "BB Xplorer Jacket",
        thumbnail: "https://store4riders.s3.ap-south-2.amazonaws.com/jacket-orange.jpg",
        images: [
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/jacket-orange.jpg", altText: "BB Xplorer - Orange" },
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/jacket-red.jpg", altText: "BB Xplorer - Red" }
        ],
        variants: [
          { sku: "OR-M", stock: 0, attributes: { color: "Orange" } },
          { sku: "RD-M", stock: 5, attributes: { color: "Red" } }
        ]
      };
      expect(getPreferredInStockColor(product)).toBe("Red");
    });

    it("returns primary color when backorders are allowed", () => {
      const product = {
        name: "Riding Jacket",
        allowBackorders: true,
        thumbnail: "https://store4riders.s3.ap-south-2.amazonaws.com/jacket-black.jpg",
        images: [
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/jacket-black.jpg", altText: "Jacket - Black" },
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/jacket-grey.jpg", altText: "Jacket - Grey" }
        ],
        variants: [
          { sku: "BK", stock: 0, attributes: { color: "Black" } },
          { sku: "GR", stock: 0, attributes: { color: "Grey" } }
        ]
      };
      expect(getPreferredInStockColor(product)).toBe("Black");
    });

    it("prioritizes an in-stock color supporting the requested preferredSize", () => {
      const product = {
        name: "Axor Apex Helmet",
        thumbnail: "https://store4riders.s3.ap-south-2.amazonaws.com/apex-red.jpg",
        images: [
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/apex-red.jpg", altText: "Apex - Red" },
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/apex-black.jpg", altText: "Apex - Black" },
        ],
        variants: [
          { sku: "RD-S", stock: 5, attributes: { color: "Red", size: "S" } },
          { sku: "RD-M", stock: 0, attributes: { color: "Red", size: "M" } },
          { sku: "BK-M", stock: 3, attributes: { color: "Black", size: "M" } },
        ],
      };
      expect(getPreferredInStockColor(product, "M")).toBe("Black");
    });

    it("handles uppercase Color attributes and selects in-stock variant when default thumbnail variant is out of stock", () => {
      const product = {
        name: "SMK Stellar Unicolour Matt Helmet",
        thumbnail: "https://store4riders.s3.ap-south-2.amazonaws.com/smk-stellar-matt-black.jpg",
        images: [
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/smk-stellar-matt-black.jpg", altText: "SMK Stellar - Matt Black" },
          { url: "https://store4riders.s3.ap-south-2.amazonaws.com/smk-stellar-matt-blue.jpg", altText: "SMK Stellar - Matt Blue" },
        ],
        variants: [
          { sku: "STELL-BLK-M", stock: 0, attributes: { Color: "Matt Black", Size: "M" } },
          { sku: "STELL-BLU-M", stock: 4, attributes: { Color: "Matt Blue", Size: "M" } },
        ],
      };
      // Primary thumbnail represents Matt Black (stock: 0). Preferred in-stock color MUST be Matt Blue!
      expect(getPreferredInStockColor(product)).toBe("Matt Blue");
    });

    it("does not false-positive on 'matt' in product name when detecting image colors", () => {
      const helmetColors = ["Matt Black", "Matt Blue", "Gloss White"];
      const blueImg = {
        url: "https://store4riders.s3.ap-south-2.amazonaws.com/smk-stellar-blue-1.jpg",
        altText: "SMK Stellar Unicolour Matt Helmet",
      };
      // Should detect Matt Blue because URL contains blue, and NOT falsely detect Matt Black just because alt text says 'Matt'
      expect(detectImageColor(blueImg, helmetColors)).toBe("Matt Blue");
    });

    it("preserves neutral Admin-uploaded images[0] cover thumbnail instead of overriding with an arbitrary variant color", () => {
      const product = {
        name: "Axor Agera Rush Full Face Helmet",
        images: [
          {
            url: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1795409565305-Axor_Agera_Rush_Full_Face_Helmet.webp?v=2",
            altText: "Axor Agera Rush Full Face Helmet",
          },
          {
            url: "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/a/x/axor-agera-rush-white-red.webp?v=2",
            altText: "Axor Agera Rush - White/Red",
          },
        ],
        colorImages: {
          "White/Red": "https://store4riders.s3.ap-south-2.amazonaws.com/white-red.jpg",
        },
        variants: [
          { sku: "AARFFH-S-WR", stock: 0, attributes: { color: "White/Red", size: "S" } },
          { sku: "AARFFH-M-WR", stock: 50, attributes: { color: "White/Red", size: "M" } },
        ],
      };
      expect(getPreferredInStockColor(product)).toBeNull();
      expect(getProductThumbnailUrl(product)).toBe(
        "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1795409565305-Axor_Agera_Rush_Full_Face_Helmet.webp?v=2"
      );
    });
  });

  describe("toCatalogCdnWebpUrl - Safe CloudFront WebP Routing", () => {
    it("rewrites S3 catalog/product .jpg and .png shard URLs to CloudFront .webp", () => {
      expect(
        toCatalogCdnWebpUrl(
          "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/2/0/20250314_114016_0000_1.png"
        )
      ).toBe("https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/2/0/20250314_114016_0000_1.webp");

      expect(
        toCatalogCdnWebpUrl(
          "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/cache/b8958a45423e3b20ccfd5339ad7730a0/c/o/colt-lite-saddlebags-54l-_1_.jpg"
        )
      ).toBe("https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/c/o/colt-lite-saddlebags-54l-_1_.webp");
    });

    it("leaves presigned URLs, already-WebP URLs, relative paths, and non-catalog paths untouched", () => {
      const signed =
        "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/a/b/item.jpg?X-Amz-Signature=abc123";
      expect(toCatalogCdnWebpUrl(signed)).toBe(signed);

      const webp = "https://d2zuvpvc0pfkya.cloudfront.net/uploads/123-hero.webp?v=2";
      expect(toCatalogCdnWebpUrl(webp)).toBe(webp);

      expect(toCatalogCdnWebpUrl("/helmetcat.jpg")).toBe("/helmetcat.jpg");
      expect(toCatalogCdnWebpUrl("https://s3.ap-south-2.amazonaws.com/store4riders/brand-logos/rolon.jpg")).toBe(
        "https://s3.ap-south-2.amazonaws.com/store4riders/brand-logos/rolon.jpg"
      );
    });
  });

  describe("preloadImageUrls - Quiet Image Cache Warmer", () => {
    const originalImage = window.Image;

    afterEach(() => {
      window.Image = originalImage;
      vi.restoreAllMocks();
    });

    it("skips empty, fallback placeholder, data, and blob URLs while deduplicating repeated loads", () => {
      const created: Array<{ src: string; decoding: string; referrerPolicy: string }> = [];
      class MockImage {
        decoding = "";
        referrerPolicy = "";
        onerror: (() => void) | null = null;
        private _src = "";
        get src() {
          return this._src;
        }
        set src(val: string) {
          this._src = val;
          created.push({
            src: val,
            decoding: this.decoding,
            referrerPolicy: this.referrerPolicy,
          });
        }
      }
      window.Image = MockImage as unknown as typeof window.Image;

      preloadImageUrls([
        null,
        undefined,
        "",
        "/no-image.svg",
        "data:image/png;base64,abc",
        "blob:https://example.com/123",
        "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/t/e/preload-dedup-1.jpg",
        "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/t/e/preload-dedup-1.jpg",
      ]);
      preloadImageUrls([
        "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/t/e/preload-dedup-1.jpg",
      ]);

      expect(created).toHaveLength(1);
      expect(created[0]).toEqual({
        src: "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/t/e/preload-dedup-1.webp",
        decoding: "async",
        referrerPolicy: "no-referrer",
      });
    });

    it("falls back to raw external URL when the CloudFront WebP preload triggers onerror", () => {
      const instances: Array<{ src: string; onerror: (() => void) | null }> = [];
      class MockImage {
        decoding = "";
        referrerPolicy = "";
        onerror: (() => void) | null = null;
        src = "";
        constructor() {
          instances.push(this);
        }
      }
      window.Image = MockImage as unknown as typeof window.Image;

      const rawUrl = "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/t/e/preload-fallback-2.jpg";
      preloadImageUrls([rawUrl]);

      expect(instances).toHaveLength(1);
      expect(instances[0].src).toBe(
        "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/t/e/preload-fallback-2.webp"
      );
      expect(typeof instances[0].onerror).toBe("function");

      instances[0].onerror?.();
      expect(instances).toHaveLength(2);
      expect(instances[1].src).toBe(rawUrl);

      // Re-firing onerror must not create a duplicate fallback load
      instances[0].onerror?.();
      expect(instances).toHaveLength(2);
    });

    it("respects convertToCdnWebp: false option", () => {
      const loadedSrcs: string[] = [];
      class MockImage {
        decoding = "";
        referrerPolicy = "";
        onerror: (() => void) | null = null;
        set src(val: string) {
          loadedSrcs.push(val);
        }
      }
      window.Image = MockImage as unknown as typeof window.Image;

      const rawUrl = "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/t/e/preload-raw-3.jpg";
      preloadImageUrls([rawUrl], { convertToCdnWebp: false });

      expect(loadedSrcs).toEqual([rawUrl]);
    });
  });

  describe("legacy S3 bucket normalization", () => {
    it("rewrites 403-returning store4riders-media ap-south-1 URLs to active ap-south-2 S3 URLs", () => {
      const legacyUrl =
        "https://store4riders-media.s3.ap-south-1.amazonaws.com/catalog/product/f/o/forma-adventure-boots---high-_2__6.jpg";
      const thumb = getProductThumbnailUrl({
        images: [{ url: legacyUrl }],
      });
      expect(thumb).toBe(
        "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/f/o/forma-adventure-boots---high-_2__6.jpg"
      );
    });

    it("rewrites private active-bucket S3 /uploads/* URLs to CloudFront while keeping presigned URLs intact", () => {
      const directS3Upload =
        "https://store4riders.s3.ap-south-2.amazonaws.com/uploads/1797764297470-LS2_FF320_STREAM_II_TRON_GLOSS_BLACK_RED.webp";
      expect(normalizeExternalImageUrl(directS3Upload)).toBe(
        "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797764297470-LS2_FF320_STREAM_II_TRON_GLOSS_BLACK_RED.webp?v=2"
      );

      const pathStyleUpload =
        "https://s3.ap-south-2.amazonaws.com/store4riders/uploads/1797764297470-helmet.webp";
      expect(normalizeExternalImageUrl(pathStyleUpload)).toBe(
        "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797764297470-helmet.webp?v=2"
      );

      const legacyBucketUpload =
        "https://store4riders-media.s3.ap-south-1.amazonaws.com/uploads/old%20photo.webp";
      expect(normalizeExternalImageUrl(legacyBucketUpload)).toBe(
        "https://d2zuvpvc0pfkya.cloudfront.net/uploads/old%20photo.webp?v=2"
      );

      const presignedUpload =
        "https://store4riders.s3.ap-south-2.amazonaws.com/uploads/1797764297470-helmet.webp?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=deadbeef";
      expect(normalizeExternalImageUrl(presignedUpload)).toBe(presignedUpload);
    });
  });
});
