/**
 * content.js
 * Orchestrates a full scan: current page + parallel scan of same-domain
 * contact/about/team pages, merges + deduplicates the results.
 * Injected on-demand via chrome.scripting.executeScript (activeTab).
 */
(function () {
  window.__WCF = window.__WCF || {};

  function sendProgress(message) {
    try {
      chrome.runtime.sendMessage({ type: "WCF_PROGRESS", message });
    } catch (e) {
      /* popup may not be listening yet, ignore */
    }
  }

  function waitForDynamicContent(timeoutMs = 100) {
    // If the DOM already has body and content, return immediately without delay
    if (document.body && document.body.children.length > 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      setTimeout(resolve, timeoutMs);
    });
  }

  function extractFromDocument(doc) {
    const { emailExtractor, phoneExtractor, socialExtractor, schemaExtractor } = window.__WCF;
    const emails = emailExtractor.extractEmails(doc);
    const phones = phoneExtractor.extractPhones(doc);
    const socials = socialExtractor.extractSocials(doc);
    const whatsapp = socialExtractor.extractWhatsapp(doc);
    const schema = schemaExtractor.extractSchemaData(doc);

    // Google Maps links
    const maps = [];
    doc.querySelectorAll("a[href]").forEach((a) => {
      const href = a.getAttribute("href") || "";
      if (/google\.[a-z.]+\/maps|maps\.google\./i.test(href)) {
        try {
          maps.push(new URL(href, doc.baseURI || window.location.href).href);
        } catch (e) {}
      }
    });

    const addresses = schema.addresses.slice();

    return { emails, phones, socials, whatsapp, schema, maps, addresses };
  }

  function mergeSocials(base, extra) {
    const norm = window.__WCF.normalizer;
    const merged = { ...base };
    Object.keys(extra).forEach((k) => {
      merged[k] = norm.dedupeArray([...(merged[k] || []), ...(extra[k] || [])]);
    });
    return merged;
  }

  async function fetchAndParse(url) {
    // Never fetch file:/// URLs or same-page URLs
    if (!url || url.startsWith("file://") || url === window.location.href) {
      return null;
    }
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000); // 2s fast timeout
      const res = await fetch(url, { credentials: "omit", signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) return null;
      const text = await res.text();
      const doc = new DOMParser().parseFromString(text, "text/html");
      const base = doc.createElement("base");
      base.href = url;
      doc.head && doc.head.prepend(base);
      return doc;
    } catch (e) {
      return null;
    }
  }

  function sanitizeCompanyName(rawTitle, domain) {
    if (!rawTitle) return "";
    const segments = rawTitle.split(/[-|•·–—]/).map((s) => s.trim()).filter(Boolean);
    const genericWords = /^(home|welcome|index|official\s+site|contact|contact\s+us|about|about\s+us|page|untitled)$/i;
    for (const seg of segments) {
      if (!genericWords.test(seg) && seg.length > 1) {
        return seg;
      }
    }
    return domain || "";
  }

  async function scan(options = {}) {
    const norm = window.__WCF.normalizer;
    const deep = !!options.deep;
    const maxPages = deep ? 6 : 3;

    sendProgress("Scanning page...");
    const startDoc = document;

    const result = {
      website: window.location.href,
      domain: norm.getDomain(window.location.href),
      companyName: "",
      pageTitle: document.title || "",
      emails: [],
      phones: [],
      whatsapp: [],
      socials: {
        facebook: [], instagram: [], linkedin: [], twitter: [], youtube: [],
        tiktok: [], pinterest: [], threads: [], snapchat: [], github: [], telegram: [],
      },
      contactPages: [],
      aboutPages: [],
      addresses: [],
      maps: [],
      pagesScanned: 0,
      scanTime: new Date().toISOString(),
    };

    // 1. Immediate live DOM extraction (takes < 10ms)
    sendProgress("Extracting contact information...");
    const initial = extractFromDocument(startDoc);
    result.pagesScanned += 1;
    result.emails.push(...initial.emails);
    result.phones.push(...initial.phones);
    result.whatsapp.push(...initial.whatsapp);
    result.socials = mergeSocials(result.socials, initial.socials);
    result.maps.push(...initial.maps);
    result.addresses.push(...initial.addresses);
    if (initial.schema.companyName) result.companyName = initial.schema.companyName;
    if (initial.schema.email) result.emails.push({ email: initial.schema.email, type: "general" });
    if (initial.schema.telephone) result.phones.push({ number: initial.schema.telephone, source: "structured data" });

    // 2. Discover related contact/about sub-pages (only on http/https)
    if (window.location.protocol.startsWith("http")) {
      const discovered = window.__WCF.pageDiscovery.discoverPages(startDoc, maxPages);

      if (discovered.length > 0) {
        sendProgress(`Scanning ${discovered.length} sub-pages...`);
        const fetchPromises = discovered.map(async (page) => {
          const doc = await fetchAndParse(page.url);
          return { page, doc };
        });

        const settled = await Promise.allSettled(fetchPromises);
        for (const item of settled) {
          if (item.status === "fulfilled" && item.value && item.value.doc) {
            const { page, doc } = item.value;
            result.pagesScanned += 1;

            if (page.type === "contact") result.contactPages.push(page.url);
            if (page.type === "about") result.aboutPages.push(page.url);

            const extracted = extractFromDocument(doc);
            result.emails.push(...extracted.emails);
            result.phones.push(...extracted.phones);
            result.whatsapp.push(...extracted.whatsapp);
            result.socials = mergeSocials(result.socials, extracted.socials);
            result.maps.push(...extracted.maps);
            result.addresses.push(...extracted.addresses);
            if (!result.companyName && extracted.schema.companyName) result.companyName = extracted.schema.companyName;
          }
        }
      }
    }

    sendProgress("Finalizing & cleaning results...");

    // Merge schema sameAs into socials
    if (initial.schema.sameAs && initial.schema.sameAs.length) {
      initial.schema.sameAs.forEach((url) => {
        Object.entries({
          facebook: /facebook\.com/i, instagram: /instagram\.com/i, linkedin: /linkedin\.com/i,
          twitter: /twitter\.com|x\.com/i, youtube: /youtube\.com|youtu\.be/i, tiktok: /tiktok\.com/i,
          pinterest: /pinterest\./i, threads: /threads\.net/i, github: /github\.com/i, telegram: /t\.me|telegram\.me/i,
        }).forEach(([platform, pattern]) => {
          if (pattern.test(url) && window.__WCF.socialExtractor.isValidSocialProfile(platform, url)) {
            result.socials[platform].push(norm.normalizeUrl(url));
          }
        });
      });
    }

    // Company name fallback
    if (!result.companyName) {
      result.companyName = sanitizeCompanyName(document.title, result.domain);
    }

    // Final dedupe pass
    result.emails = norm.dedupeBy(result.emails, (e) => e.email);
    result.phones = norm.dedupeBy(result.phones, (p) => norm.normalizePhone(p.number));
    result.whatsapp = norm.dedupeBy(result.whatsapp, (w) => w.number);
    result.maps = norm.dedupeArray(result.maps);
    result.addresses = norm.dedupeArray(result.addresses);
    result.contactPages = norm.dedupeArray(result.contactPages);
    result.aboutPages = norm.dedupeArray(result.aboutPages);
    Object.keys(result.socials).forEach((k) => {
      result.socials[k] = norm.dedupeArray(result.socials[k]);
    });

    sendProgress("Done");
    return result;
  }

  window.__WCF.scan = scan;
})();
