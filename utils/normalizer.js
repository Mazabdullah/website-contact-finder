/**
 * normalizer.js
 * Shared normalization + deduplication helpers used by every extractor.
 * Exposed on window.__WCF.normalizer so other injected scripts can use it.
 */
(function () {
  window.__WCF = window.__WCF || {};

  function normalizeEmail(email) {
    return (email || "").trim().toLowerCase().replace(/^mailto:/i, "").split("?")[0];
  }

  function normalizeUrl(url) {
    if (!url) return "";
    try {
      const u = new URL(url, window.location.href);
      u.hash = "";
      // strip trailing slash and leading "www."/protocol differences for comparison purposes,
      // but keep a clean https URL for display.
      let clean = u.origin.replace(/^http:/, "https:") + u.pathname.replace(/\/+$/, "");
      return clean + u.search;
    } catch (e) {
      return url.trim();
    }
  }

  function normalizePhone(raw) {
    if (!raw) return "";
    let digits = raw.replace(/[^\d+]/g, "");
    // Collapse multiple leading plus signs
    digits = digits.replace(/^\++/, "+");
    return digits;
  }

  function dedupeArray(arr) {
    return Array.from(new Set((arr || []).filter(Boolean)));
  }

  function dedupeBy(arr, keyFn) {
    const seen = new Set();
    const out = [];
    for (const item of arr || []) {
      const key = keyFn(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  }

  function sameOrigin(url) {
    try {
      return new URL(url, window.location.href).origin === window.location.origin;
    } catch (e) {
      return false;
    }
  }

  function getDomain(url) {
    try {
      const u = new URL(url);
      if (u.protocol === "file:") {
        const parts = u.pathname.split("/").filter(Boolean);
        return decodeURIComponent(parts.pop() || "local-file");
      }
      return u.hostname.replace(/^www\./, "");
    } catch (e) {
      return "";
    }
  }

  window.__WCF.normalizer = {
    normalizeEmail,
    normalizeUrl,
    normalizePhone,
    dedupeArray,
    dedupeBy,
    sameOrigin,
    getDomain,
  };
})();
