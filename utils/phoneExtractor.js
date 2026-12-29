/**
 * phoneExtractor.js
 * Finds publicly visible phone numbers (tel: links, structured attributes, and context-verified text patterns).
 * Strictly filters out dates, timestamps, dimensions, prices, and noise.
 */
(function () {
  window.__WCF = window.__WCF || {};

  // Matches formatted international & local phone numbers
  // e.g. +1 (555) 123-4567, +44 20 7946 0958, +92 300 1234567, (021) 3456-7890, 1-800-555-0199
  const PHONE_REGEX = /(?:\+?\d{1,4}[-.\s]?)?(?:\(?\d{2,5}\)?[-.\s]?)?\d{3,4}[-.\s]?\d{3,4}(?:[-.\s]?\d{1,4})?/g;

  // Words that indicate phone proximity
  const PHONE_KEYWORDS = /(?:phone|tel|telephone|call|mobile|cell|contact|fax|hotline|support|toll[\s-]?free|whatsapp)/i;

  // Patterns to strictly reject (Dates, Dimensions, Times, Prices, etc.)
  const FALSE_POSITIVE_PATTERNS = [
    /^(?:19|20)\d{2}[-/.](?:0[1-9]|1[0-2])[-/.](?:0[1-9]|[12]\d|3[01])$/, // 2024-05-12
    /^(?:0[1-9]|1[0-2])[-/.](?:0[1-9]|[12]\d|3[01])[-/.](?:19|20)\d{2}$/, // 05/12/2024
    /^\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm))?$/i, // 12:30:00 PM
    /^\d{2,4}\s*[xX*×]\s*\d{2,4}(?:\s*[xX*×]\s*\d{2,4})?$/, // 1920x1080
    /^[$€£¥₹]\s*[\d,.]+(?:\s*[-–—]\s*[$€£¥₹]?\s*[\d,.]+)?$/, // $100 - $200
    /^(?:012345|123456|987654|000000|111111)/, // Sequential or repeated
    /^\d{4}$/, // 4 digit year or code
  ];

  function digitsOnly(s) {
    return (s || "").replace(/\D/g, "");
  }

  function looksLikePhone(candidate, isDirectAttribute = false) {
    if (!candidate) return false;
    const trimmed = candidate.trim().replace(/^[^+\d(]+/, "").replace(/[^+\d)]+$/, "");
    if (!trimmed) return false;

    // Check false positive patterns
    for (const pat of FALSE_POSITIVE_PATTERNS) {
      if (pat.test(trimmed)) return false;
    }

    const digits = digitsOnly(trimmed);
    // Standard E.164 phone length: 7 to 15 digits
    if (digits.length < 7 || digits.length > 15) return false;

    // Reject all identical digits (e.g. 111111111)
    if (/^(\d)\1+$/.test(digits)) return false;

    // If it came directly from tel: or data-phone, trust it if length is valid
    if (isDirectAttribute) return true;

    // For plain text matches, require some structural characteristics (brackets, dashes, plus, spaces)
    // to prevent matching random numbers like tracking codes or hex values.
    const hasFormatting = /[\s().-]/.test(trimmed) || trimmed.startsWith("+");
    if (!hasFormatting && digits.length > 10) return false;

    // Must have at least 2 distinct digits
    const uniqueDigits = new Set(digits.split(""));
    if (uniqueDigits.size < 3) return false;

    return true;
  }

  function cleanPhoneNumber(raw) {
    return raw
      .replace(/[^\d+()\s.-]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractPhones(doc) {
    const results = [];

    // 1. tel: links (Highest confidence)
    doc.querySelectorAll('a[href^="tel:"]').forEach((a) => {
      let raw = decodeURIComponent(a.getAttribute("href").replace(/^tel:/i, "")).split("?")[0].trim();
      if (looksLikePhone(raw, true)) {
        results.push({ number: cleanPhoneNumber(raw), source: "tel link" });
      }
    });

    // 2. Structured attributes (itemprop, data-phone, etc.)
    doc.querySelectorAll("[data-phone], [data-telephone], [itemprop='telephone']").forEach((el) => {
      const val = el.getAttribute("data-phone") || el.getAttribute("data-telephone") || el.getAttribute("content") || el.textContent;
      if (val && looksLikePhone(val, true)) {
        results.push({ number: cleanPhoneNumber(val), source: "structured attribute" });
      }
    });

    // 3. Scan text near phone-related elements / keywords
    const walker = doc.createTreeWalker(doc.body || doc, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parentTag = node.parentElement ? node.parentElement.tagName : "";
        if (["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE"].includes(parentTag)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent.trim();
      if (!text || text.length > 200) continue;

      const parentText = (node.parentElement && node.parentElement.textContent) || "";
      const hasPhoneContext = PHONE_KEYWORDS.test(parentText) || PHONE_KEYWORDS.test(text);

      const matches = text.match(PHONE_REGEX);
      if (matches) {
        matches.forEach((m) => {
          const trimmed = m.trim();
          if (looksLikePhone(trimmed, hasPhoneContext)) {
            // Only add if it has standard delimiters or context
            if (hasPhoneContext || /[\s().-]/.test(trimmed) || trimmed.startsWith("+")) {
              results.push({ number: cleanPhoneNumber(trimmed), source: hasPhoneContext ? "contact text" : "page text" });
            }
          }
        });
      }
    }

    const norm = window.__WCF.normalizer;
    const seen = new Set();
    const deduped = [];
    for (const r of results) {
      const key = norm.normalizePhone(r.number);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      deduped.push({ number: r.number, source: r.source });
    }
    return deduped;
  }

  window.__WCF.phoneExtractor = { extractPhones, looksLikePhone };
})();
