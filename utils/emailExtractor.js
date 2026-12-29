/**
 * emailExtractor.js
 * Finds publicly visible email addresses in a DOM document.
 * Includes support for Cloudflare obfuscation, HTML entity encoding, and text patterns.
 */
(function () {
  window.__WCF = window.__WCF || {};

  // Reasonably strict email pattern
  const EMAIL_REGEX = /[a-zA-Z0-9][a-zA-Z0-9._%+-]{0,63}@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,62}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,62}[a-zA-Z0-9])?)+/g;
  
  // Obfuscated emails: e.g. "info [at] example [dot] com" or "sales(at)domain(dot)com"
  const OBFUSCATED_EMAIL_REGEX = /([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|@)\s*([a-zA-Z0-9.-]+)\s*(?:\[dot\]|\(dot\)|\.)\s*([a-zA-Z]{2,10})/gi;

  // Extensions / patterns that indicate a false positive (image filenames, retina assets, etc).
  const FALSE_POSITIVE_EXT = /\.(png|jpe?g|gif|svg|webp|ico|css|js|json|woff2?|ttf|eot|mp4|pdf|avif|bmp|tiff)(\?|$)/i;
  const FALSE_POSITIVE_HOST_HINTS = /^(2x|3x|1x|example\.com|domain\.com|yoursite\.com|email\.com|test\.com|sentry\.io|wixpress\.com)$/i;

  function decodeCloudflareEmail(encodedString) {
    try {
      let email = "";
      const r = parseInt(encodedString.substr(0, 2), 16);
      for (let n = 2; n < encodedString.length; n += 2) {
        const charCode = parseInt(encodedString.substr(n, 2), 16) ^ r;
        email += String.fromCharCode(charCode);
      }
      return email;
    } catch (e) {
      return null;
    }
  }

  function decodeHtmlEntities(str) {
    if (!str || !str.includes("&")) return str;
    const txt = document.createElement("textarea");
    txt.innerHTML = str;
    return txt.value;
  }

  function classifyType(email) {
    const local = email.split("@")[0].toLowerCase();
    if (/^(sales|business|biz|commercial|deals)/.test(local)) return "sales";
    if (/^(support|help|helpdesk|service|care|assist)/.test(local)) return "support";
    if (/^(info|hello|hi|contact|team|office|reach)/.test(local)) return "general";
    if (/^(careers|jobs|hr|recruitment|talent|work)/.test(local)) return "careers";
    if (/^(press|media|pr|news)/.test(local)) return "media";
    if (/^(billing|accounts|finance|invoice)/.test(local)) return "billing";
    return "other";
  }

  function isLikelyValid(email) {
    if (!email || email.length > 254 || email.length < 5) return false;
    if (FALSE_POSITIVE_EXT.test(email)) return false;
    const parts = email.split("@");
    if (parts.length !== 2) return false;
    const [local, domain] = parts;
    if (!local || !domain) return false;
    if (FALSE_POSITIVE_HOST_HINTS.test(domain)) return false;
    if (!domain.includes(".")) return false;
    
    // TLD must be at least 2 alpha characters
    const tld = domain.split(".").pop();
    if (!tld || tld.length < 2 || /\d/.test(tld)) return false;

    // Reject obvious tracking-id looking locals: long hex/uuid-like strings.
    if (/^[0-9a-f]{16,}$/i.test(local)) return false;
    // Reject dummy template placeholders
    if (/^(user|username|email|yourname|name|test)$/i.test(local) && /^(example|domain|site|company)\./i.test(domain)) return false;

    return true;
  }

  function extractEmails(doc) {
    const found = [];

    // 1. Cloudflare protected email elements
    doc.querySelectorAll("[data-cfemail], a[href*='/cdn-cgi/l/email-protection#']").forEach((el) => {
      let enc = el.getAttribute("data-cfemail");
      if (!enc) {
        const href = el.getAttribute("href") || "";
        const hashMatch = href.match(/email-protection#([a-zA-Z0-9]+)/);
        if (hashMatch) enc = hashMatch[1];
      }
      if (enc) {
        const decoded = decodeCloudflareEmail(enc);
        if (decoded && isLikelyValid(decoded)) found.push(decoded);
      }
    });

    // 2. mailto: links (highest confidence)
    doc.querySelectorAll('a[href^="mailto:"]').forEach((a) => {
      let raw = a.getAttribute("href").replace(/^mailto:/i, "").split("?")[0];
      raw = decodeURIComponent(raw);
      raw = decodeHtmlEntities(raw);
      if (isLikelyValid(raw)) found.push(raw);
    });

    // 3. Visible text content (skip script/style/noscript)
    const walker = doc.createTreeWalker(doc.body || doc, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parentTag = node.parentElement ? node.parentElement.tagName : "";
        if (["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE"].includes(parentTag)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node;
    while ((node = walker.nextNode())) {
      const text = decodeHtmlEntities(node.textContent);
      // Standard emails
      const matches = text.match(EMAIL_REGEX);
      if (matches) {
        matches.forEach((m) => {
          if (isLikelyValid(m)) found.push(m);
        });
      }

      // Obfuscated e.g. "contact [at] company [dot] com"
      let obfMatch;
      while ((obfMatch = OBFUSCATED_EMAIL_REGEX.exec(text)) !== null) {
        const reconstructed = `${obfMatch[1]}@${obfMatch[2]}.${obfMatch[3]}`.replace(/\s+/g, "");
        if (isLikelyValid(reconstructed)) found.push(reconstructed);
      }
    }

    // 4. Common attributes that carry emails
    doc.querySelectorAll("[data-email], [title*='@'], [aria-label*='@'], [content*='@']").forEach((el) => {
      const candidates = [
        el.getAttribute("data-email"),
        el.getAttribute("title"),
        el.getAttribute("aria-label"),
        el.getAttribute("content"),
      ];
      candidates.forEach((c) => {
        if (!c) return;
        const decoded = decodeHtmlEntities(c);
        const matches = decoded.match(EMAIL_REGEX);
        if (matches) matches.forEach((m) => isLikelyValid(m) && found.push(m));
      });
    });

    const norm = window.__WCF.normalizer;
    const normalized = found.map(norm.normalizeEmail);
    const deduped = norm.dedupeArray(normalized);

    return deduped.map((email) => ({ email, type: classifyType(email) }));
  }

  window.__WCF.emailExtractor = { extractEmails, isLikelyValid };
})();
