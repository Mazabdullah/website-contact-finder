/**
 * pageDiscovery.js
 * Finds same-domain internal links that likely point to contact/about/team
 * pages, so they can be fetched and scanned in addition to the current page.
 */
(function () {
  window.__WCF = window.__WCF || {};

  const PAGE_KEYWORDS = [
    { key: "contact", patterns: [/^\/?contact-us\/?$/i, /^\/?contact\/?$/i, /^\/?get-in-touch\/?$/i, /contact/i] },
    { key: "about", patterns: [/^\/?about-us\/?$/i, /^\/?about\/?$/i, /about/i] },
    { key: "team", patterns: [/team/i] },
    { key: "company", patterns: [/^\/?company\/?$/i, /company/i] },
    { key: "support", patterns: [/support/i] },
    { key: "location", patterns: [/locations?/i] },
  ];

  function classifyLink(pathname) {
    for (const group of PAGE_KEYWORDS) {
      for (const pattern of group.patterns) {
        if (pattern.test(pathname)) return group.key;
      }
    }
    return null;
  }

  function discoverPages(doc, maxPages = 10) {
    const norm = window.__WCF.normalizer;
    const found = {}; // key -> url (first match wins per category)
    const priorityOrder = ["contact", "about", "team", "company", "support", "location"];

    doc.querySelectorAll("a[href]").forEach((a) => {
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("javascript:") || href.startsWith("mailto:") || href.startsWith("tel:")) {
        return;
      }
      let absolute;
      try {
        absolute = new URL(href, doc.baseURI || window.location.href).href;
      } catch (e) {
        return;
      }
      if (!norm.sameOrigin(absolute)) return;

      const path = new URL(absolute).pathname;
      const key = classifyLink(path);
      if (key && !found[key]) {
        found[key] = norm.normalizeUrl(absolute);
      }
    });

    const ordered = priorityOrder.filter((k) => found[k]).map((k) => ({ type: k, url: found[k] }));
    return ordered.slice(0, Math.max(0, maxPages - 1)); // -1 reserves a slot for the current page
  }

  window.__WCF.pageDiscovery = { discoverPages };
})();
