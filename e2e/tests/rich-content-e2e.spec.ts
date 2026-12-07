import { test, expect, type Page } from "@playwright/test";

const E2E_API_BASE = "http://127.0.0.1:4099";

async function seedIsolatedAdminSession(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "auth-storage",
      JSON.stringify({
        state: {
          user: {
            _id: "e2e-admin-1",
            id: "e2e-admin-1",
            name: "E2E Admin",
            email: "e2e-admin@store4riders.test",
            role: "super_admin",
          },
          isAuthenticated: true,
          lastTokenRefreshAt: Date.now(),
          scope: "admin",
        },
        version: 0,
      })
    );
  });
}

async function stubExternalVideoFrames(page: Page) {
  await page.route("https://www.youtube-nocookie.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><html><body style='margin:0;background:#111;color:#fff;display:flex;align-items:center;justify-content:center;font-family:sans-serif'>YouTube Inline Player</body></html>",
    })
  );
  await page.route("https://player.vimeo.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><html><body style='margin:0;background:#111;color:#fff;display:flex;align-items:center;justify-content:center;font-family:sans-serif'>Vimeo Inline Player</body></html>",
    })
  );
}

async function assertInlineIframeDimensions(page: Page, selector: string, expectedSrcPart: string) {
  const iframe = page.locator(selector).first();
  await expect(iframe).toBeVisible();
  const src = await iframe.getAttribute("src");
  expect(src).toContain(expectedSrcPart);
  const box = await iframe.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(220);
  expect(box!.height).toBeGreaterThan(120);
}

test.describe("Zero-DB End-to-End Rich Content, Video Embeds & Responsive Layout", () => {
  test.beforeEach(async ({ page, request }) => {
    await request.post(`${E2E_API_BASE}/__e2e__/reset`);
    await stubExternalVideoFrames(page);
    await seedIsolatedAdminSession(page);
  });

  test("Blog Article: Admin create -> Preview -> Publish -> Live SSR Desktop & Mobile responsive + inline video", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/blog/new");

    const titleInput = page.getByPlaceholder("e.g. How to Choose the Right Helmet for Indian Highway Touring");
    await expect(titleInput).toBeVisible({ timeout: 15000 });
    await titleInput.fill("E2E Touring Helmet Guide");

    // Insert 2-column Image + Explanation layout
    await page.getByRole("button", { name: /\+ 2-Col Image \+ Text/i }).click();

    // Embed YouTube Shorts video via RichTextEditor Video modal
    await page.getByTitle("Embed YouTube Video").click();
    await page.getByPlaceholder("e.g. https://www.youtube.com/watch?v=dQw4w9WgXcQ").fill(
      "https://youtube.com/shorts/dQw4w9WgXcQ"
    );
    await page.getByRole("button", { name: "Embed Video" }).click();

    // Insert image via RichTextEditor Image modal
    await page.getByTitle("Insert Image (Upload or URL)").click();
    await page.getByPlaceholder("https://...").fill("http://127.0.0.1:3099/helmetcat.jpg");
    await page.getByPlaceholder("e.g. Aerodynamic spoiler ventilation").fill("Touring Helmet Photo");
    await page.getByRole("button", { name: "Insert Image" }).click();

    // Paste HTML with both YouTube iframe and untrusted evil iframe directly into editor
    await page.locator('[contenteditable="true"]').evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData(
        "text/html",
        '<p>Safety Check</p><iframe src="https://evil.example/phish"></iframe>'
      );
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });

    // Verify Live Preview inside Blog Admin
    await page.getByRole("button", { name: /Live Preview/i }).click();
    await expect(page.locator(".guide-article-body.s4r-rich-content")).toContainText("Safety Check");
    await expect(page.locator(".guide-article-body.s4r-rich-content table.s4r-media-table")).toBeVisible();
    await assertInlineIframeDimensions(
      page,
      ".guide-article-body.s4r-rich-content iframe",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
    );
    await expect(page.locator('.guide-article-body.s4r-rich-content iframe[src*="evil.example"]')).toHaveCount(0);

    // Publish post to isolated in-memory API
    const createReqPromise = page.waitForResponse(
      (res) => res.url().includes("/api/v1/blog/admin/posts") && res.request().method() === "POST"
    );
    await page.getByRole("button", { name: /^Publish$/i }).click();
    const createRes = await createReqPromise;
    expect(createRes.status()).toBe(201);
    await expect(page).toHaveURL(/\/admin\/blog/);

    // Verify live SSR Blog Article on Desktop
    await page.goto("/guides/post/e2e-touring-helmet-guide");
    const articleBody = page.locator(".guide-article-body.s4r-rich-content");
    await expect(articleBody).toBeVisible({ timeout: 15000 });
    await assertInlineIframeDimensions(
      page,
      ".guide-article-body.s4r-rich-content iframe",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
    );

    const mediaCells = articleBody.locator("table.s4r-media-table tr").first().locator("td");
    await expect(mediaCells).toHaveCount(2);
    await expect(articleBody.locator("table.s4r-media-table thead")).toHaveCount(0);

    const desktopLeftBox = await mediaCells.nth(0).boundingBox();
    const desktopRightBox = await mediaCells.nth(1).boundingBox();
    expect(desktopLeftBox).not.toBeNull();
    expect(desktopRightBox).not.toBeNull();
    expect(desktopRightBox!.x).toBeGreaterThan(desktopLeftBox!.x);

    // Verify Mobile (375px) stacking and zero horizontal page overflow
    await page.setViewportSize({ width: 375, height: 812 });
    const mobileLeftBox = await mediaCells.nth(0).boundingBox();
    const mobileRightBox = await mediaCells.nth(1).boundingBox();
    expect(mobileRightBox!.y).toBeGreaterThanOrEqual(mobileLeftBox!.y + mobileLeftBox!.height - 4);
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasOverflow).toBe(false);
  });

  test("Product Description: Admin ProductForm SEO tab -> Update -> Live PDP Desktop & Mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/products/e2e-prod-1/edit");

    const seoTabBtn = page.getByRole("button", { name: /SEO & Content/i });
    await expect(seoTabBtn).toBeVisible({ timeout: 15000 });
    await seoTabBtn.click();

    // Target second RichTextEditor (Full Product Description)
    await page.getByTitle(/Insert Pre-made Templates/i).nth(1).click();
    await page.getByText("Image + Explanation (2-Col)").click();

    await page.getByTitle("Embed YouTube Video").nth(1).click();
    await page.getByPlaceholder("e.g. https://www.youtube.com/watch?v=dQw4w9WgXcQ").fill(
      "https://www.youtube.com/live/Live1234567"
    );
    await page.getByRole("button", { name: "Embed Video" }).click();

    // Verify HTML Source toggle works without losing video or s4r-media-table
    const htmlToggle = page.getByTitle("Toggle Raw HTML Source Code").nth(1);
    await htmlToggle.click();
    const rawTextarea = page.getByPlaceholder("<div>Paste or write raw HTML code here...</div>");
    await expect(rawTextarea).toBeVisible();
    await expect(rawTextarea).toHaveValue(/s4r-media-table/);
    await expect(rawTextarea).toHaveValue(/Live1234567/);
    await htmlToggle.click();

    // Save via review modal (ProductForm renders both top and bottom Update Product buttons)
    await page.getByRole("button", { name: /Update Product/i }).first().click();
    const saveReqPromise = page.waitForResponse(
      (res) => res.url().includes("/api/v1/products/") && res.request().method() === "PUT"
    );
    await page.getByRole("button", { name: /Confirm & Save Changes/i }).click();
    const saveRes = await saveReqPromise;
    expect(saveRes.status()).toBe(200);
    await expect(page).toHaveURL(/\/admin\/products/);

    // Verify live SSR PDP renders 2-col table & inline video
    await page.goto("/e2e-touring-jacket");
    await expect(page.locator(".magento-layout table.s4r-media-table")).toBeVisible({ timeout: 15000 });
    await assertInlineIframeDimensions(
      page,
      ".magento-layout iframe",
      "https://www.youtube-nocookie.com/embed/Live1234567"
    );

    // Check Mobile stacking on PDP
    await page.setViewportSize({ width: 375, height: 812 });
    const cells = page.locator(".magento-layout table.s4r-media-table tr").first().locator("td");
    const box0 = await cells.nth(0).boundingBox();
    const box1 = await cells.nth(1).boundingBox();
    expect(box1!.y).toBeGreaterThanOrEqual(box0!.y + box0!.height - 4);
  });

  test("Policy Pages: Admin Settings unified RichTextEditor -> Save -> Live policy page", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/settings?tab=policies");

    await expect(page.getByText(/Policy & Page Content Editor/i)).toBeVisible({ timeout: 15000 });

    await page.getByTitle(/Insert Pre-made Templates/i).click();
    await page.getByText("Image + Explanation (2-Col)").click();

    await page.getByTitle("Embed YouTube Video").click();
    await page.getByPlaceholder("e.g. https://www.youtube.com/watch?v=dQw4w9WgXcQ").fill(
      "https://vimeo.com/123456789"
    );
    await page.getByRole("button", { name: "Embed Video" }).click();

    // Check Admin Storefront Preview
    await page.getByRole("button", { name: /Storefront Preview/i }).click();
    await expect(page.locator(".policy-prose.s4r-rich-content table.s4r-media-table")).toBeVisible();
    await assertInlineIframeDimensions(
      page,
      ".policy-prose.s4r-rich-content iframe",
      "https://player.vimeo.com/video/123456789"
    );

    const saveReqPromise = page.waitForResponse(
      (res) => res.url().includes("/api/v1/settings") && res.request().method() === "PUT"
    );
    await page.getByRole("button", { name: /Save All Pages/i }).click();
    const saveRes = await saveReqPromise;
    expect(saveRes.status()).toBe(200);

    // Verify live Policy Page SSR
    await page.goto("/returns-replacements-store4riders");
    await expect(page.locator(".policy-prose.s4r-rich-content table.s4r-media-table")).toBeVisible({
      timeout: 15000,
    });
    await assertInlineIframeDimensions(
      page,
      ".policy-prose.s4r-rich-content iframe",
      "https://player.vimeo.com/video/123456789"
    );
  });

  test("Categories: Admin Category Description + Video -> Save -> Storefront accordion", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/categories");

    const editBtn = page.getByTitle("Edit Category").first();
    await expect(editBtn).toBeVisible({ timeout: 15000 });
    await editBtn.click();

    // First RichTextEditor in modal is Category Description
    await page.getByTitle(/Insert Pre-made Templates/i).first().click();
    await page.getByText("Image + Explanation (2-Col)").first().click();

    await page.getByTitle("Embed YouTube Video").first().click();
    await page.getByPlaceholder("e.g. https://www.youtube.com/watch?v=dQw4w9WgXcQ").fill(
      "https://youtu.be/dQw4w9WgXcQ"
    );
    await page.getByRole("button", { name: "Embed Video" }).click();

    const saveReqPromise = page.waitForResponse(
      (res) => res.url().includes("/api/v1/admin/categories/") && res.request().method() === "PUT"
    );
    const revalidatePromise = page.waitForResponse(
      (res) => res.url().includes("/api/revalidate") && res.request().method() === "POST"
    );
    await page.getByRole("button", { name: /Save Changes/i }).click();
    const [saveRes, revalRes] = await Promise.all([saveReqPromise, revalidatePromise]);
    expect(saveRes.status()).toBe(200);
    expect(revalRes.status()).toBe(200);

    // Visit live storefront category page and expand Category Description accordion
    await page.goto("/motorcycle-helmets");
    const descToggle = page.getByRole("button", { name: /Category Description/i });
    await expect(descToggle).toBeVisible({ timeout: 15000 });
    await descToggle.click();

    await expect(page.locator(".s4r-rich-content table.s4r-media-table")).toBeVisible();
    await assertInlineIframeDimensions(
      page,
      ".s4r-rich-content iframe",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
    );
  });
});
