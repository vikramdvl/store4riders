import http from "node:http";

const PORT = Number(process.env.E2E_API_PORT || 4099);

function slugify(value = "") {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function createInitialState() {
  const categories = [
    {
      _id: "e2e-cat-helmets",
      id: "e2e-cat-helmets",
      name: "Motorcycle Helmets",
      slug: "motorcycle-helmets",
      linkUrl: "/motorcycle-helmets",
      description: "<p>Initial category description</p>",
      faqs: [
        {
          question: "Are these helmets ISI certified?",
          answer: "<p>Yes, all helmets meet ISI/ECE certification standards.</p>",
        },
      ],
      includeInMenu: true,
      attributeSetCode: "Helmets",
      specDefinitions: [],
      heroCategoryIds: [],
      children: [],
      hasDbRecord: true,
    },
  ];

  const products = [
    {
      _id: "e2e-prod-1",
      id: "e2e-prod-1",
      name: "E2E Touring Gear Jacket",
      sku: "E2E-JACKET-01",
      slug: "e2e-touring-jacket",
      brand: "Rynox",
      categoryId: "e2e-cat-helmets",
      categorySlug: "motorcycle-helmets",
      categorySlugs: ["motorcycle-helmets"],
      magentoCategories: "Motorcycle Helmets",
      productType: "simple",
      status: "published",
      visibility: "Catalog, Search",
      basePrice: 6999,
      specialPrice: 5999,
      stockStatus: 1,
      qty: 10,
      weight: 1.6,
      weightUnit: "kg",
      countryOfManufacture: "India",
      shortDescription: "<p>All-weather touring jacket with CE Level 2 armor.</p>",
      description: "<p>Initial product description.</p>",
      images: [
        {
          id: "e2e-img-1",
          url: "http://127.0.0.1:3099/helmetcat.jpg",
          altText: "E2E Touring Gear Jacket",
          isBase: true,
        },
      ],
      variants: [],
      customAttributes: [],
      faqs: [],
      relatedSkus: [],
      upsellSkus: [],
      crosssellSkus: [],
    },
  ];

  const blogCategories = [
    {
      _id: "e2e-blog-cat-1",
      name: "Riding Gear Guides",
      slug: "riding-gear-guides",
      description: "Expert riding gear guides",
      articleCount: 0,
      order: 1,
      isActive: true,
    },
  ];

  const blogPosts = [];

  const settings = {
    _id: "e2e-settings-1",
    taxRate: 18,
    freeShippingThreshold: 1999,
    shippingCost: 99,
    enabledGateways: ["payu", "ccavenue", "cod"],
    supportPhone: "+91 9876543210",
    supportEmail: "support@store4riders.test",
    footerConfig: {},
    policyPages: [
      {
        slug: "returns-replacements-store4riders",
        title: "Returns & Size Exchange Policy",
        subtitle: "Hassle-free 7-day size exchange for motorcycle gear.",
        badge: "Size & Fit Guarantee",
        lastUpdated: "October 2026",
        summaryAlertTitle: "Exchange-Only Policy",
        summaryAlertText: "Keep original tags and packaging intact.",
        summaryAlertType: "info",
        contentHtml: "<h2>1. Return Window</h2><p>Items are eligible within 7 days of delivery.</p>",
        isActive: true,
      },
    ],
    guidesHeroTitle: "Motorcycle Guides & Expert Advice",
    guidesHeroDescription: "E2E test guides hub.",
  };

  return { categories, products, blogCategories, blogPosts, settings };
}

const state = createInitialState();

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res, req, statusCode, payload) {
  const origin = req.headers.origin || "http://127.0.0.1:3099";
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization,x-auth-scope",
  });
  res.end(JSON.stringify(payload));
}

const adminUser = {
  _id: "e2e-admin-1",
  id: "e2e-admin-1",
  name: "E2E Admin",
  email: "e2e-admin@store4riders.test",
  role: "super_admin",
};

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || `127.0.0.1:${PORT}`}`);
  const pathname = urlObj.pathname;
  const method = (req.method || "GET").toUpperCase();

  if (method === "OPTIONS") {
    const origin = req.headers.origin || "http://127.0.0.1:3099";
    res.writeHead(204, {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization,x-auth-scope",
    });
    res.end();
    return;
  }

  // Test reset endpoint so test cases can verify isolation cleanly
  if (method === "POST" && pathname === "/__e2e__/reset") {
    const fresh = createInitialState();
    state.categories = fresh.categories;
    state.products = fresh.products;
    state.blogCategories = fresh.blogCategories;
    state.blogPosts = fresh.blogPosts;
    state.settings = fresh.settings;
    return sendJson(res, req, 200, { success: true });
  }

  // Health & redirects
  if (pathname === "/api/health" || pathname === "/api/v1/health") {
    return sendJson(res, req, 200, { success: true, status: "ok", mode: "isolated-e2e-in-memory" });
  }
  if (pathname === "/api/v1/url-redirects/active-map") {
    return sendJson(res, req, 200, { success: true, data: [] });
  }
  if (pathname === "/api/v1/url-redirects/resolve") {
    return sendJson(res, req, 200, { success: true, data: { matched: false } });
  }

  // Admin auth + SSE live stream
  if (pathname === "/api/v1/auth/me") {
    return sendJson(res, req, 200, { success: true, data: { user: adminUser } });
  }
  if (pathname === "/api/v1/users/me") {
    return sendJson(res, req, 200, { success: true, data: adminUser });
  }
  if (pathname === "/api/v1/auth/refresh" && method === "POST") {
    return sendJson(res, req, 200, {
      success: true,
      data: { accessToken: "e2e-access-token", refreshToken: "e2e-refresh-token", user: adminUser },
    });
  }
  if (pathname === "/api/v1/admin/stream") {
    const origin = req.headers.origin || "http://127.0.0.1:3099";
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
    });
    res.write('event: connected\ndata: {"ok":true}\n\n');
    const hb = setInterval(() => res.write(": keepalive\n\n"), 15000);
    req.on("close", () => clearInterval(hb));
    return;
  }

  // Upload stub (returns real local static image served by frontend without hitting AWS S3)
  if (pathname === "/api/v1/upload" || pathname === "/api/v1/upload/image") {
    const localUrl = "http://127.0.0.1:3099/helmetcat.jpg";
    return sendJson(res, req, 200, { success: true, data: { url: localUrl, key: "e2e/helmetcat.jpg" }, url: localUrl });
  }

  // Settings & Policy pages
  if (pathname === "/api/v1/settings" || pathname === "/api/v1/settings/public") {
    if (method === "PUT") {
      const body = await readJsonBody(req);
      state.settings = { ...state.settings, ...body };
      return sendJson(res, req, 200, { success: true, data: state.settings });
    }
    return sendJson(res, req, 200, { success: true, data: state.settings });
  }

  // Blog Admin + Public
  if (pathname === "/api/v1/blog/admin/categories" || pathname === "/api/v1/blog/categories") {
    return sendJson(res, req, 200, { success: true, data: state.blogCategories });
  }
  if (pathname === "/api/v1/blog/page-seo") {
    return sendJson(res, req, 200, {
      success: true,
      data: { heroTitle: state.settings.guidesHeroTitle, heroDescription: state.settings.guidesHeroDescription },
    });
  }
  if (pathname === "/api/v1/blog/admin/posts") {
    if (method === "POST") {
      const body = await readJsonBody(req);
      const id = `e2e-post-${state.blogPosts.length + 1}`;
      const post = {
        ...body,
        _id: id,
        slug: body.slug ? slugify(body.slug) : slugify(body.title || id),
        status: body.status || "published",
        publishedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        readingTimeMinutes: 3,
        wordCount: 150,
        author: body.author || { name: "E2E Editorial Team", jobTitle: "Gear Specialist" },
      };
      state.blogPosts.unshift(post);
      return sendJson(res, req, 201, { success: true, data: post });
    }
    return sendJson(res, req, 200, {
      success: true,
      data: {
        items: state.blogPosts,
        totalCount: state.blogPosts.length,
        page: 1,
        limit: 50,
        totalPages: 1,
      },
    });
  }
  if (pathname.startsWith("/api/v1/blog/admin/posts/")) {
    const id = decodeURIComponent(pathname.replace("/api/v1/blog/admin/posts/", ""));
    const idx = state.blogPosts.findIndex((p) => p._id === id || p.slug === id);
    if (idx === -1) return sendJson(res, req, 404, { success: false, error: "Not found" });
    if (method === "PUT") {
      const body = await readJsonBody(req);
      state.blogPosts[idx] = { ...state.blogPosts[idx], ...body, updatedAt: new Date().toISOString() };
    }
    return sendJson(res, req, 200, { success: true, data: state.blogPosts[idx] });
  }
  if (pathname === "/api/v1/blog/posts") {
    const pub = state.blogPosts.filter((p) => p.status === "published");
    return sendJson(res, req, 200, {
      success: true,
      data: { items: pub, totalCount: pub.length, page: 1, limit: 15, totalPages: 1 },
    });
  }
  if (pathname.startsWith("/api/v1/blog/posts/")) {
    const rest = decodeURIComponent(pathname.replace("/api/v1/blog/posts/", ""));
    if (rest.endsWith("/related") || rest.endsWith("/related-products") || rest.endsWith("/comments")) {
      return sendJson(res, req, 200, { success: true, data: [] });
    }
    const post = state.blogPosts.find((p) => p.slug === rest || p._id === rest);
    if (!post) return sendJson(res, req, 404, { success: false, error: "Blog post not found" });
    return sendJson(res, req, 200, { success: true, data: post });
  }

  // Categories
  if (pathname === "/api/v1/categories/tree" || pathname === "/api/v1/categories") {
    return sendJson(res, req, 200, { success: true, data: state.categories });
  }
  if (pathname.startsWith("/api/v1/admin/categories/")) {
    const id = decodeURIComponent(pathname.replace("/api/v1/admin/categories/", ""));
    const idx = state.categories.findIndex((c) => c._id === id || c.slug === id);
    if (idx === -1) return sendJson(res, req, 404, { success: false, error: "Category not found" });
    if (method === "PUT") {
      const body = await readJsonBody(req);
      state.categories[idx] = { ...state.categories[idx], ...body };
      return sendJson(res, req, 200, { success: true, data: state.categories[idx] });
    }
    return sendJson(res, req, 200, { success: true, data: state.categories[idx] });
  }
  if (pathname.startsWith("/api/v1/categories/")) {
    const slug = decodeURIComponent(pathname.replace("/api/v1/categories/", ""));
    const cat = state.categories.find((c) => c.slug === slug || c._id === slug);
    if (!cat) return sendJson(res, req, 404, { success: false, error: "Category not found" });
    return sendJson(res, req, 200, { success: true, data: cat });
  }

  // Brands & Reviews
  if (pathname === "/api/v1/brands/page-seo") {
    return sendJson(res, req, 200, { success: true, data: { heroTitle: "Brands", heroDescription: "" } });
  }
  if (pathname === "/api/v1/brands") {
    return sendJson(res, req, 200, {
      success: true,
      data: [{ _id: "e2e-brand-rynox", name: "Rynox", slug: "rynox", isActive: true }],
    });
  }
  if (pathname === "/api/v1/reviews/store-rating") {
    return sendJson(res, req, 200, { success: true, data: { averageRating: 4.8, totalReviews: 820, reviews: [] } });
  }
  if (pathname.startsWith("/api/v1/reviews/")) {
    return sendJson(res, req, 200, { success: true, data: [] });
  }

  // Products
  if (pathname === "/api/v1/products/aggregations") {
    return sendJson(res, req, 200, { success: true, data: { brands: [], sizes: [], colours: [], categories: [] } });
  }
  if (pathname === "/api/v1/products/by-skus") {
    return sendJson(res, req, 200, { success: true, data: [] });
  }
  if (pathname === "/api/v1/products") {
    if (method === "POST") {
      const body = await readJsonBody(req);
      const id = `e2e-prod-${state.products.length + 1}`;
      const prod = { ...body, _id: id, id, slug: body.slug || slugify(body.name || id) };
      state.products.push(prod);
      return sendJson(res, req, 201, { success: true, data: prod });
    }
    return sendJson(res, req, 200, {
      success: true,
      data: { items: state.products, totalCount: state.products.length, page: 1, limit: 20, totalPages: 1 },
    });
  }
  if (pathname.startsWith("/api/v1/products/")) {
    const rest = decodeURIComponent(pathname.replace("/api/v1/products/", ""));
    if (rest.endsWith("/kit") || rest.endsWith("/upsell") || rest.endsWith("/cross-sell")) {
      return sendJson(res, req, 200, { success: true, data: [] });
    }
    const idx = state.products.findIndex((p) => p._id === rest || p.slug === rest);
    if (idx === -1) return sendJson(res, req, 404, { success: false, error: "Product not found" });
    if (method === "PUT") {
      const body = await readJsonBody(req);
      state.products[idx] = { ...state.products[idx], ...body };
      return sendJson(res, req, 200, { success: true, data: state.products[idx] });
    }
    return sendJson(res, req, 200, { success: true, data: state.products[idx] });
  }

  // Homepage fallback (for layout/nav fetches)
  if (pathname === "/api/v1/homepage") {
    return sendJson(res, req, 200, { success: true, data: { sections: [] } });
  }

  // Safe catch-all so unrelated dashboard widgets never crash E2E tests
  return sendJson(res, req, 200, { success: true, data: [] });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[isolated-e2e-api] Running in-memory E2E API on http://127.0.0.1:${PORT}`);
});
