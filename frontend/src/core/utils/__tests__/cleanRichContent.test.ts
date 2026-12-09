import { describe, it, expect, vi } from 'vitest';
import {
  cleanRichContent,
  extractDescriptionAndFaqs,
  stripHtml,
  handleRichTextClick,
  hasMeaningfulRichHtml,
  normalizeRichHtmlForSave,
} from '../cleanRichContent';

describe('cleanRichContent Utility', () => {
  it('should wrap tables in responsive overflow-x-auto container with border-collapse', () => {
    const rawTable = '<table><tr><th>Feature</th><th>Spec</th></tr><tr><td>Shell</td><td>Carbon</td></tr></table>';
    const cleaned = cleanRichContent(rawTable);

    expect(cleaned).toContain('overflow-x-auto');
    expect(cleaned).toContain('border-collapse');
    expect(cleaned).toContain('<table class="w-full min-w-full');
  });

  it('should prevent double wrapping if table is already wrapped', () => {
    const doubleTable = '<div class="overflow-x-auto"><table><tr><td>Cell</td></tr></table></div>';
    const cleaned = cleanRichContent(doubleTable);

    // Count occurrences of overflow-x-auto
    const count = (cleaned.match(/overflow-x-auto/g) || []).length;
    expect(count).toBe(1);
  });

  it('should strip dangerous scripts and untrusted iframes while preserving trusted YouTube and Vimeo video embeds', () => {
    const html = [
      '<p>Safe</p>',
      '<script>alert("hack")</script>',
      '<iframe src="https://evil.com/phish"></iframe>',
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" onclick="alert(1)"></iframe>',
      '<iframe src="https://player.vimeo.com/video/123456789"></iframe>',
    ].join('');
    const cleaned = cleanRichContent(html);

    expect(cleaned).not.toContain('<script');
    expect(cleaned).not.toContain('evil.com');
    expect(cleaned).not.toContain('onclick');
    expect(cleaned).toContain('Safe');
    expect(cleaned).toContain('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(cleaned).toContain('https://player.vimeo.com/video/123456789');
  });

  it('should strip inline javascript event handlers (onerror, onclick)', () => {
    const xss = '<img src="fake.jpg" onerror="alert(1)" onclick="steal()" />';
    const cleaned = cleanRichContent(xss);

    expect(cleaned).not.toContain('onerror');
    expect(cleaned).not.toContain('onclick');
    expect(cleaned).toContain('fake.jpg');
  });

  it('should rewrite legacy store4riders.com and .html URLs to internal Next.js routes', () => {
    const legacy = '<a href="https://www.store4riders.com/helmets/full-face-helmets.html">Full Face</a>';
    const cleaned = cleanRichContent(legacy);

    expect(cleaned).toContain('href="/helmets/full-face-helmets"');
    expect(cleaned).not.toContain('.html');
    expect(cleaned).not.toContain('https://www.store4riders.com');
  });

  it('should rewrite staging and sslip.io Store4Riders URLs to internal Next.js routes', () => {
    const html =
      '<p><a href="https://s4r.65.254.81.79.sslip.io/riding-gear/off-road-motocross-riding-gear" target="_blank" rel="nofollow">Off Road</a> and <a href="https://staging.store4riders.com/riding-gear/touring-gear.html">Touring</a></p>';
    const cleaned = cleanRichContent(html);

    expect(cleaned).toContain('href="/riding-gear/off-road-motocross-riding-gear"');
    expect(cleaned).toContain('href="/riding-gear/touring-gear"');
    expect(cleaned).not.toContain('sslip.io');
    expect(cleaned).not.toContain('staging.store4riders.com');
    expect(cleaned).not.toContain('nofollow');
  });

  it('should keep internal links dofollow and add nofollow to external links', () => {
    const mixed = '<p><a href="/motorcycle-helmets">Helmets</a> and <a href="https://youtube.com/watch?v=123">Review</a></p>';
    const cleaned = cleanRichContent(mixed);

    // Internal link is clean dofollow
    expect(cleaned).toContain('<a href="/motorcycle-helmets">Helmets</a>');
    expect(cleaned).not.toContain('<a href="/motorcycle-helmets" rel="nofollow');

    // External link has nofollow and target="_blank"
    expect(cleaned).toContain('href="https://youtube.com/watch?v=123" target="_blank" rel="nofollow noopener noreferrer"');
  });

  it('should convert red brand hyperlinks to blue color classes', () => {
    const raw = '<p>Check out our <a href="/riding-jackets" class="text-brand underline hover:text-brand/80 font-medium">Jacket Guide</a></p>';
    const cleaned = cleanRichContent(raw);

    expect(cleaned).toContain('class="text-blue-600 underline hover:text-blue-800 font-medium"');
    expect(cleaned).not.toContain('text-brand');
  });

  it('should decode escaped HTML entities like &lt;p&gt; into proper HTML tags', () => {
    const escaped = '&lt;p&gt;High quality silencer for &lt;strong&gt;Interceptor 650&lt;/strong&gt;&lt;/p&gt;';
    const cleaned = cleanRichContent(escaped);

    expect(cleaned).toContain('<p>');
    expect(cleaned).toContain('<strong>Interceptor 650</strong>');
    expect(cleaned).not.toContain('&lt;');
  });

  it('should preserve FAQ sections and rewrite renamed blog slugs when preserveFaqs is true', () => {
    const blogHtml = `
      <p>Read <a href="https://www.store4riders.com/guides/post/motorcycle-rain-riding-what-to-wear">rain gear</a> and <a href="https://www.store4riders.com/helmets.html">helmets</a>.</p>
      <h2>Frequently Asked Questions</h2>
      <p><strong>Q1: How do I stay dry?</strong></p>
    `;
    const cleaned = cleanRichContent(blogHtml, { preserveFaqs: true });

    expect(cleaned).toContain('Frequently Asked Questions');
    expect(cleaned).toContain('Q1: How do I stay dry?');
    expect(cleaned).toContain('href="/guides/post/stay-dry-while-riding-motorcycle-in-rains"');
    expect(cleaned).toContain('href="/helmets"');
  });

  it('should normalize self-closing and styled inline blog images without duplicate class or stray slash', () => {
    const rich = `
      <figure><img src="https://d2zuvpvc0pfkya.cloudfront.net/uploads/blog-pic.webp" alt="Riding pic" class="rounded-xl mx-auto" /></figure>
      <img class="product-image-photo hovered-img" src="https://example.com/hover.jpg" />
      <img src="https://www.store4riders.com/static/frontend/Codazon/unlimited_codekaar/en_US/Magento_Catalog/images/product/placeholder/small_image.jpg" />
    `;
    const cleaned = cleanRichContent(rich, { preserveFaqs: true });

    expect(cleaned).not.toContain('/ class=');
    expect(cleaned).not.toContain('hovered-img');
    expect(cleaned).not.toContain('placeholder/small_image.jpg');
    expect(cleaned).toContain('class="rounded-xl mx-auto max-w-full h-auto rounded-md shadow-xs my-2"');
    expect(cleaned).toContain('loading="lazy" />');
  });

  it('should strip text-align: justify and redundant &nbsp; gaps to prevent word-spacing rivers across all screens', () => {
    const justified = `<p style="text-align: justify; color: #333; margin-bottom: 10px;" align="justify">Stormproof&nbsp;&nbsp;dry&nbsp;bag description</p><p style='text-align: justify;' class="ql-align-justify">Second paragraph</p><table><tr><td>&nbsp;</td></tr></table>`;
    const cleaned = cleanRichContent(justified);

    expect(cleaned).not.toContain('text-align: justify');
    expect(cleaned).not.toContain('align="justify"');
    expect(cleaned).not.toContain('ql-align-justify');
    expect(cleaned).toContain('margin-bottom: 10px');
    expect(cleaned).toContain('Stormproof dry bag description');
    expect(cleaned).toContain('<td class="border border-neutral-200 p-2 align-top text-xs sm:text-sm">&nbsp;</td>');
  });

  it('should strip raw Magento widget/block/config directives and resolve store URLs without touching normal prose', () => {
    const magentoHtml = `
      <p>They are comfortable for using whole day.</p>
      <p>{{widget
        type="Codazon\\ProductFilter\\Block\\Product\\ProductsList"
        display_type="all_products"
        products_count="10"
        items_0="2"}}</p>
      <div>{{block class="Magento\\Cms\\Block\\Block" block_id="promo_banner"}}</div>
      <p>Browse <a href="{{store direct_url="riding-pants.html"}}">Riding Pants</a> now.</p>
    `;
    const cleaned = cleanRichContent(magentoHtml, { preserveFaqs: true });

    expect(cleaned).toContain('They are comfortable for using whole day.');
    expect(cleaned).not.toContain('{{widget');
    expect(cleaned).not.toContain('Codazon\\ProductFilter');
    expect(cleaned).not.toContain('{{block');
    expect(cleaned).toContain('href="/riding-pants"');
  });
});

describe('stripHtml Utility', () => {
  it('should cleanly strip all HTML tags and normalize whitespace for Googlebot schema', () => {
    const html = '<p>This is <strong>ECE 22.06</strong> certified with &nbsp; EPS liner.</p>';
    const stripped = stripHtml(html);

    expect(stripped).toBe('This is ECE 22.06 certified with EPS liner.');
    expect(stripped).not.toContain('<');
    expect(stripped).not.toContain('&nbsp;');
  });
});

describe('handleRichTextClick Utility', () => {
  it('scrolls to in-page TOC anchor links without redirecting to homepage', () => {
    document.body.innerHTML = `
      <div>
        <a id="toc-link" href="#Purpose ">Purpose</a>
        <p id="Purpose">Target section</p>
      </div>
    `;
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
    const router = { push: vi.fn() };
    const link = document.getElementById('toc-link')!;

    handleRichTextClick(
      { target: link, preventDefault: vi.fn() } as unknown as React.MouseEvent<HTMLElement>,
      router
    );

    expect(router.push).not.toHaveBeenCalled();
    expect(scrollToSpy).toHaveBeenCalled();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '#Purpose');

    scrollToSpy.mockRestore();
    replaceStateSpy.mockRestore();
  });
});

describe('Rich HTML emptiness helpers', () => {
  it('treats cleared editor artifacts like <p><br></p> and <p>&nbsp;</p> as empty', () => {
    expect(hasMeaningfulRichHtml('')).toBe(false);
    expect(hasMeaningfulRichHtml('<p><br></p>')).toBe(false);
    expect(hasMeaningfulRichHtml('<p>&nbsp;</p><br/>')).toBe(false);
    expect(normalizeRichHtmlForSave('<p><br></p>')).toBe('');
    expect(normalizeRichHtmlForSave('<p>&nbsp;</p>')).toBe('');
  });

  it('preserves real prose and embedded media tags cleanly', () => {
    expect(hasMeaningfulRichHtml('<p>ECE 22.06 Helmet</p>')).toBe(true);
    expect(hasMeaningfulRichHtml('<img src="https://cdn.example.com/chart.webp" alt="Chart" />')).toBe(true);
    expect(normalizeRichHtmlForSave('  <p>Answer</p>  ')).toBe('<p>Answer</p>');
  });

  it('preserves <thead> and <tbody> tags without rewriting <thead> as <th>', () => {
    const html = '<table><thead><tr><th>Feature</th><th>Spec</th></tr></thead><tbody><tr><td>Armor</td><td>CE Level 2</td></tr></tbody></table>';
    const cleaned = cleanRichContent(html);

    expect(cleaned).toContain('<thead>');
    expect(cleaned).toContain('<tbody>');
    expect(cleaned).not.toContain('<thead><thead>');
    // Only the two real <th> cells should receive the styled <th> markup
    expect(cleaned.match(/<th\b/g)?.length).toBe(2);
  });

  it('adds s4r-media-table class for 2-column image+explanation tables without <th>', () => {
    const html = '<table><tbody><tr><td><img src="https://cdn.example.com/a.webp" alt="A" /></td><td><p>Explained</p></td></tr></tbody></table>';
    const cleaned = cleanRichContent(html);

    expect(cleaned).toContain("s4r-media-table");
    expect(cleaned).toContain("overflow-x-auto");
  });

  it('preserves non-overflow card wrappers around tables and remains idempotent on re-sanitization', () => {
    const cardWrapped = '<div class="my-4 bg-slate-50"><table><tr><th colspan="2">Specs</th></tr><tr><td>Shell</td><td>Polycarbonate</td></tr></table></div><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>';
    const firstPass = cleanRichContent(cardWrapped);
    const secondPass = cleanRichContent(firstPass);

    expect(firstPass).toContain('<div class="my-4 bg-slate-50">');
    expect(firstPass).toContain('</div></div>');
    expect(secondPass).toContain('colspan="2"');
    expect((secondPass.match(/overflow-x-auto/g) || []).length).toBe(1);
    expect(secondPass).toContain('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });

  it('normalizes edge-case .html links (hashes, trailing slashes, spaced href, protocol-less) without corrupting external .html URLs', () => {
    const html = `
      <p>
        <a href="https://www.store4riders.com/axor-apex-helmet.html#specs">Hash</a>
        <a href = "https://store4riders.com/riding-jackets.html/?color=red">Spaced & Trailing</a>
        <a href="www.store4riders.com/motorcycle-helmets.html">Protocol-less</a>
        <a href="https://example.com/safety-manual.html">External HTML</a>
      </p>
    `;
    const cleaned = cleanRichContent(html);

    expect(cleaned).toContain('href="/axor-apex-helmet#specs"');
    expect(cleaned).toContain('href="/riding-jackets?color=red"');
    expect(cleaned).toContain('href="/motorcycle-helmets"');
    expect(cleaned).toContain('href="https://example.com/safety-manual.html" target="_blank" rel="nofollow noopener noreferrer"');
  });

  it('demotes embedded <h1> tags to <h2> when demoteH1ToH2 is true', () => {
    const html = '<h1 class="title">BluArmor C10 Overview</h1><p>Bluetooth intercom</p>';
    const cleaned = cleanRichContent(html, { preserveFaqs: true, demoteH1ToH2: true });

    expect(cleaned).not.toMatch(/<h1\b/i);
    expect(cleaned).toContain('<h2 class="title">BluArmor C10 Overview</h2>');
  });
});

describe('extractDescriptionAndFaqs Utility', () => {
  it('extracts FAQs from legacy description HTML when existingFaqs is empty and strips trailing FAQ block', () => {
    const rawHtml = `
      <p>BluArmor C10 Bluetooth communicator for helmets.</p>
      <h2>Frequently Asked Questions</h2>
      <p><strong>Q1. Is it waterproof?</strong><br/>Yes, IP67 rated for monsoon rides.</p>
      <p><strong>Q2. What is the battery life?</strong></p>
      <p>Up to 16 hours of talk time.</p>
    `;

    const result = extractDescriptionAndFaqs(rawHtml, []);

    expect(result.descriptionHtml).toContain('BluArmor C10 Bluetooth communicator');
    expect(result.descriptionHtml).not.toContain('Frequently Asked Questions');
    expect(result.faqs).toHaveLength(2);
    expect(result.faqs[0].question).toBe('Is it waterproof?');
    expect(result.faqs[0].answer).toContain('IP67 rated');
    expect(result.faqs[1].question).toBe('What is the battery life?');
    expect(result.faqs[1].answer).toContain('16 hours');
  });

  it('preserves existing structured FAQs without overwriting them', () => {
    const rawHtml = '<p>Product overview</p><h2>FAQs</h2><p><strong>Q1. Old?</strong><br/>Old answer.</p>';
    const existing = [{ question: 'Saved FAQ?', answer: 'Saved answer.' }];

    const result = extractDescriptionAndFaqs(rawHtml, existing);

    expect(result.faqs).toEqual(existing);
    expect(result.descriptionHtml).toBe('<p>Product overview</p>');
  });
});
