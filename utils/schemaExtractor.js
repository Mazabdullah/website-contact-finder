/**
 * schemaExtractor.js
 * Pulls Organization / LocalBusiness / OpenGraph data out of a document:
 * company name, email, telephone, sameAs (social) links, and address.
 */
(function () {
  window.__WCF = window.__WCF || {};

  function safeJsonParse(text) {
    try {
      return JSON.parse(text);
    } catch (e) {
      return null;
    }
  }

  function flattenJsonLd(doc) {
    const blocks = [];
    doc.querySelectorAll('script[type="application/ld+json"]').forEach((el) => {
      const parsed = safeJsonParse(el.textContent);
      if (!parsed) return;
      const items = Array.isArray(parsed) ? parsed : parsed["@graph"] ? parsed["@graph"] : [parsed];
      items.forEach((item) => item && blocks.push(item));
    });
    return blocks;
  }

  function formatAddress(address) {
    if (!address) return null;
    if (typeof address === "string") return address;
    const parts = [
      address.streetAddress,
      address.addressLocality,
      address.addressRegion,
      address.postalCode,
      address.addressCountry,
    ].filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  }

  function extractSchemaData(doc) {
    const blocks = flattenJsonLd(doc);
    const result = {
      companyName: null,
      email: null,
      telephone: null,
      sameAs: [],
      addresses: [],
    };

    const relevantTypes = ["Organization", "LocalBusiness", "Corporation", "Store", "Restaurant"];

    blocks.forEach((item) => {
      const type = Array.isArray(item["@type"]) ? item["@type"] : [item["@type"]];
      const isRelevant = type.some((t) => t && relevantTypes.some((rt) => String(t).includes(rt)));
      if (!isRelevant) return;

      if (!result.companyName && item.name) result.companyName = String(item.name).trim();
      if (!result.email && item.email) result.email = String(item.email).replace(/^mailto:/i, "");
      if (!result.telephone && item.telephone) result.telephone = String(item.telephone);
      if (Array.isArray(item.sameAs)) result.sameAs.push(...item.sameAs);
      else if (item.sameAs) result.sameAs.push(item.sameAs);

      const addr = formatAddress(item.address);
      if (addr) result.addresses.push(addr);

      if (item.contactPoint) {
        const points = Array.isArray(item.contactPoint) ? item.contactPoint : [item.contactPoint];
        points.forEach((cp) => {
          if (!result.telephone && cp.telephone) result.telephone = String(cp.telephone);
          if (!result.email && cp.email) result.email = String(cp.email).replace(/^mailto:/i, "");
        });
      }
    });

    // OpenGraph fallback for company name
    if (!result.companyName) {
      const ogSiteName = doc.querySelector('meta[property="og:site_name"]');
      const ogTitle = doc.querySelector('meta[property="og:title"]');
      if (ogSiteName && ogSiteName.content) result.companyName = ogSiteName.content.trim();
      else if (ogTitle && ogTitle.content) result.companyName = ogTitle.content.trim();
    }

    // <title> fallback
    if (!result.companyName && doc.title) {
      result.companyName = doc.title.split(/[-|•·]/)[0].trim();
    }

    return result;
  }

  window.__WCF.schemaExtractor = { extractSchemaData };
})();
