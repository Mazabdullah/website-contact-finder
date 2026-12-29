/**
 * socialExtractor.js
 * Finds social profile links and WhatsApp links from anchor tags on the page.
 * Strictly filters out share dialogs, policies, login pages, and post/video links.
 */
(function () {
  window.__WCF = window.__WCF || {};

  const PLATFORM_PATTERNS = {
    facebook: /(?:^|\.)facebook\.com|fb\.com/i,
    instagram: /(?:^|\.)instagram\.com/i,
    linkedin: /(?:^|\.)linkedin\.com/i,
    twitter: /(?:^|\.)(twitter\.com|x\.com)/i,
    youtube: /(?:^|\.)youtube\.com|youtu\.be/i,
    tiktok: /(?:^|\.)tiktok\.com/i,
    pinterest: /(?:^|\.)pinterest\./i,
    threads: /(?:^|\.)threads\.net/i,
    snapchat: /(?:^|\.)snapchat\.com/i,
    github: /(?:^|\.)github\.com/i,
    telegram: /(?:^|\.)(t\.me|telegram\.me)/i,
  };

  // Generic unwanted paths across social platforms
  const IGNORE_GENERIC_PATHS = /(sharer|share\.php|share-offsite|shareArticle|intent\/|plugins|widgets|dialog\/|privacy|terms|legal|policy|policies|security|cookie|cookies|login|signin|signup|register|recover|help|support|settings|about|contact|feedback|explore|search|feed)/i;

  const PLATFORM_FILTERS = {
    facebook: (path) => !/^\/?(policies|privacy|terms|help|sharer|login|signup|dialog|tr|plugins|pages|ads)/i.test(path) && path.length > 1,
    instagram: (path) => !/^\/?(p|reel|stories|explore|developer|legal|accounts|direct|about)\/?/i.test(path) && path.length > 1,
    linkedin: (path) => /^\/?(company|in|school|showcase)\/[a-zA-Z0-9_-]+/i.test(path),
    twitter: (path) => !/^\/?(intent|share|privacy|tos|explore|notifications|home|search|login|signup|personalization)\/?/i.test(path) && path.length > 1,
    youtube: (path) => /^\/?(@[a-zA-Z0-9_.-]+|c\/|channel\/|user\/)/i.test(path),
    tiktok: (path) => /^\/?(@[a-zA-Z0-9_.-]+)/i.test(path),
    pinterest: (path) => !/^\/?(pin|ideas|today|topics|business|about)\/?/i.test(path) && path.length > 1,
    threads: (path) => /^\/?(@[a-zA-Z0-9_.-]+)/i.test(path),
    snapchat: (path) => /^\/?(add\/[a-zA-Z0-9_.-]+)/i.test(path),
    github: (path) => !/^\/?(features|pricing|enterprise|customer-stories|login|join|trending|about|contact|topics|marketplace|readme)\/?/i.test(path) && path.length > 1,
    telegram: (path) => path.length > 1 && !/^\/?(s|share|joinchat)\/?$/i.test(path),
  };

  function isValidSocialProfile(platform, absoluteUrl) {
    try {
      const u = new URL(absoluteUrl);
      const path = u.pathname;
      if (IGNORE_GENERIC_PATHS.test(path) || IGNORE_GENERIC_PATHS.test(u.search)) {
        return false;
      }
      const filter = PLATFORM_FILTERS[platform];
      if (filter) {
        return filter(path);
      }
      return path.length > 1 && path !== "/";
    } catch (e) {
      return false;
    }
  }

  function extractSocials(doc) {
    const norm = window.__WCF.normalizer;
    const socials = {
      facebook: [], instagram: [], linkedin: [], twitter: [], youtube: [],
      tiktok: [], pinterest: [], threads: [], snapchat: [], github: [], telegram: [],
    };

    doc.querySelectorAll("a[href]").forEach((a) => {
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("javascript:") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      let absolute;
      try {
        absolute = new URL(href, doc.baseURI || window.location.href).href;
      } catch (e) {
        return;
      }

      for (const [platform, pattern] of Object.entries(PLATFORM_PATTERNS)) {
        if (pattern.test(absolute)) {
          if (isValidSocialProfile(platform, absolute)) {
            socials[platform].push(norm.normalizeUrl(absolute));
          }
          break;
        }
      }
    });

    Object.keys(socials).forEach((k) => {
      socials[k] = norm.dedupeArray(socials[k]);
    });

    return socials;
  }

  function extractWhatsapp(doc) {
    const norm = window.__WCF.normalizer;
    const results = [];

    doc.querySelectorAll("a[href]").forEach((a) => {
      const href = a.getAttribute("href") || "";
      let absolute;
      try {
        absolute = new URL(href, doc.baseURI || window.location.href).href;
      } catch (e) {
        return;
      }

      let number = null;
      const waMe = absolute.match(/wa\.me\/(\+?\d+)/i);
      const apiWhatsapp = absolute.match(/api\.whatsapp\.com\/send\?.*phone=(\+?\d+)/i);
      if (waMe) number = waMe[1];
      else if (apiWhatsapp) number = apiWhatsapp[1];

      if (number) {
        const clean = number.startsWith("+") ? number : `+${number}`;
        if (clean.length >= 8 && clean.length <= 16) {
          results.push({ number: clean, url: absolute });
        }
      }
    });

    return norm.dedupeBy(results, (r) => r.number);
  }

  window.__WCF.socialExtractor = { extractSocials, extractWhatsapp, isValidSocialProfile };
})();
