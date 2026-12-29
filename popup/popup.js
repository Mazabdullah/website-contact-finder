/**
 * popup.js
 * Drives the popup UI: triggers the injected content-script scan,
 * renders results, handles copy/export, and manages saved leads.
 */

const UTIL_FILES = [
  "utils/normalizer.js",
  "utils/emailExtractor.js",
  "utils/phoneExtractor.js",
  "utils/socialExtractor.js",
  "utils/schemaExtractor.js",
  "utils/pageDiscovery.js",
];

let lastResult = null;
let activeTabId = null;

const el = (id) => document.getElementById(id);

// SVG Icon Helpers
const ICONS = {
  copy: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`,
  open: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>`,
  check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
  trash: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`,
};

/* ----------------------------- Init ----------------------------- */

document.addEventListener("DOMContentLoaded", async () => {
  const tab = await getActiveTab();
  if (tab) {
    activeTabId = tab.id;
    el("currentDomain").textContent = safeDomain(tab.url);
  }

  // Tab navigation
  el("tabScanBtn").addEventListener("click", () => switchTab("scan"));
  el("tabLeadsBtn").addEventListener("click", () => switchTab("leads"));

  // Scan & Actions
  el("scanBtn").addEventListener("click", handleScan);
  el("copyAllBtn").addEventListener("click", handleCopyAll);
  el("copyAllEmailsBtn").addEventListener("click", handleCopyAllEmails);
  el("exportCsvBtn").addEventListener("click", handleExportCsv);
  el("exportJsonBtn").addEventListener("click", handleExportJson);
  el("saveLeadBtn").addEventListener("click", handleSaveLead);

  // Leads Screen Actions
  el("leadSearch").addEventListener("input", renderLeadsList);
  el("leadSort").addEventListener("change", renderLeadsList);
  el("exportAllLeadsBtn").addEventListener("click", handleExportAllLeads);

  // Website card actions
  document.getElementById("websiteCard").addEventListener("click", handleCardActionClick);

  // Runtime progress updates
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "WCF_PROGRESS") {
      el("progressText").textContent = msg.message;
    }
  });

  // Update leads badge count on startup
  updateLeadsBadge();
});

function getActiveTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => resolve(tabs && tabs[0]));
  });
}

function safeDomain(url) {
  try {
    const u = new URL(url);
    if (u.protocol === "file:") {
      const parts = u.pathname.split("/").filter(Boolean);
      return decodeURIComponent(parts.pop() || "local-file");
    }
    return u.hostname.replace(/^www\./, "") || url;
  } catch (e) {
    return url || "—";
  }
}

function switchTab(name) {
  el("tabScanBtn").classList.toggle("active", name === "scan");
  el("tabLeadsBtn").classList.toggle("active", name === "leads");
  el("scanScreen").classList.toggle("hidden", name !== "scan");
  el("leadsScreen").classList.toggle("hidden", name !== "leads");

  if (name === "leads") {
    renderLeadsList();
  }
}

async function updateLeadsBadge() {
  const leads = await getLeads();
  const badge = el("leadsCountBadge");
  if (badge) {
    badge.textContent = leads.length;
  }
}

/* ----------------------------- Scan Flow ----------------------------- */

async function handleScan() {
  el("errorState").classList.add("hidden");
  el("resultsArea").classList.add("hidden");
  el("emptyState").classList.add("hidden");
  el("progressArea").classList.remove("hidden");
  el("progressText").textContent = "Starting website analysis...";
  el("scanBtn").disabled = true;

  const deep = el("deepScanToggle").checked;
  let tab = null;

  try {
    tab = await getActiveTab();
    if (!tab || !tab.id) {
      throw new Error("No active browser tab found. Please select a website tab and try again.");
    }
    activeTabId = tab.id;
    el("currentDomain").textContent = safeDomain(tab.url);

    const url = tab.url || "";
    if (url.startsWith("chrome://") || url.startsWith("chrome-extension://") || url.startsWith("edge://") || url.startsWith("about:") || url.includes("chromewebstore.google.com")) {
      throw new Error("Chrome restricts extensions on browser system pages. Please open a public website or local HTML file.");
    }

    if (!/^(https?|file):/i.test(url)) {
      throw new Error("This page type cannot be scanned. Please open an HTTP, HTTPS, or local HTML file.");
    }

    // Inject utility modules + orchestrator into the page
    await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      files: [...UTIL_FILES, "content/content.js"],
    });

    // Run the scan inside the page context
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      func: (opts) => window.__WCF.scan(opts),
      args: [{ deep }],
    });

    lastResult = result;
    renderResults(result);

    // Auto-save lead if option is enabled
    if (el("autoSaveToggle").checked) {
      await handleSaveLead(true);
    }
  } catch (err) {
    console.error(err);
    let msg = err && err.message ? err.message : "Unable to scan this page.";
    if (tab && tab.url && tab.url.startsWith("file://") && msg.toLowerCase().includes("cannot access")) {
      msg = "To scan local files (file://), open chrome://extensions, click 'Details' on Website Contact Finder, and turn ON 'Allow access to file URLs'.";
    }
    showError(msg);
  } finally {
    el("progressArea").classList.add("hidden");
    el("scanBtn").disabled = false;
  }
}

function showError(message) {
  const errBox = el("errorState");
  el("errorMessage").textContent = message;
  errBox.classList.remove("hidden");
  el("emptyState").classList.add("hidden");
  el("resultsArea").classList.add("hidden");
}

/* ----------------------------- Rendering ----------------------------- */

function renderResults(r) {
  el("resultsArea").classList.remove("hidden");

  // Website details
  el("rCompany").textContent = r.companyName || r.domain || "—";
  el("rDomain").textContent = r.domain || "—";
  const avatarChar = (r.companyName || r.domain || "C").charAt(0).toUpperCase();
  el("rAvatar").textContent = avatarChar;

  // Reset Save Lead button state
  const saveBtn = el("saveLeadBtn");
  saveBtn.classList.remove("saved");
  el("saveLeadBtnText").textContent = "Save Lead";

  const totalFound =
    r.emails.length + r.phones.length + r.whatsapp.length +
    Object.values(r.socials).reduce((a, arr) => a + arr.length, 0);

  if (totalFound === 0) {
    showError("This page does not appear to contain publicly available contact information.");
    el("resultsArea").classList.remove("hidden");
  }

  // 1. Emails
  renderList("emailsCard", "emailsList", r.emails, (item) => ({
    main: item.email,
    tag: item.type,
    badgeClass: `badge-${item.type || "other"}`,
    onCopy: () => copyText(item.email),
    onOpen: () => chrome.tabs.create({ url: `mailto:${item.email}` }),
  }));

  // 2. Phones
  renderList("phonesCard", "phonesList", r.phones, (item) => ({
    main: item.number,
    tag: item.source,
    badgeClass: "badge-other",
    onCopy: () => copyText(item.number),
    onOpen: () => chrome.tabs.create({ url: `tel:${item.number.replace(/[^\d+]/g, "")}` }),
  }));

  // 3. WhatsApp
  renderList("whatsappCard", "whatsappList", r.whatsapp, (item) => ({
    main: item.number,
    onCopy: () => copyText(item.number),
    onOpen: () => chrome.tabs.create({ url: item.url }),
  }));

  // 4. Socials
  renderSocials(r.socials);

  // 5. Pages
  const pages = [
    ...r.contactPages.map((url) => ({ label: "Contact", url })),
    ...r.aboutPages.map((url) => ({ label: "About", url })),
  ];
  renderList("pagesCard", "pagesList", pages, (item) => ({
    main: item.url,
    tag: item.label,
    badgeClass: "badge-general",
    onCopy: () => copyText(item.url),
    onOpen: () => chrome.tabs.create({ url: item.url }),
  }));

  // 6. Addresses & Maps
  const addressItems = [
    ...r.addresses.map((a) => ({ main: a, tag: "address" })),
    ...r.maps.map((m) => ({ main: m, tag: "maps" })),
  ];
  renderList("addressCard", "addressList", addressItems, (item) => ({
    main: item.main,
    tag: item.tag,
    badgeClass: "badge-other",
    onCopy: () => copyText(item.main),
    onOpen: item.tag === "maps" ? () => chrome.tabs.create({ url: item.main }) : null,
  }));

  renderStats(r);
}

function renderList(cardId, listId, items, mapFn) {
  const card = el(cardId);
  const list = el(listId);
  list.innerHTML = "";
  if (!items || items.length === 0) {
    card.classList.add("hidden");
    return;
  }
  card.classList.remove("hidden");
  items.forEach((raw) => {
    const { main, tag, badgeClass, onCopy, onOpen } = mapFn(raw);
    const row = document.createElement("div");
    row.className = "item-row";

    const mainSpan = document.createElement("div");
    mainSpan.className = "item-main";

    const textSpan = document.createElement("span");
    textSpan.textContent = main;
    textSpan.title = main;
    mainSpan.appendChild(textSpan);

    if (tag) {
      const tagSpan = document.createElement("span");
      tagSpan.className = `item-badge ${badgeClass || "badge-other"}`;
      tagSpan.textContent = tag;
      mainSpan.appendChild(tagSpan);
    }

    const actions = document.createElement("div");
    actions.className = "item-actions";

    if (onCopy) {
      const copyBtn = document.createElement("button");
      copyBtn.className = "icon-action-btn";
      copyBtn.innerHTML = ICONS.copy;
      copyBtn.title = "Copy";
      copyBtn.addEventListener("click", onCopy);
      actions.appendChild(copyBtn);
    }
    if (onOpen) {
      const openBtn = document.createElement("button");
      openBtn.className = "icon-action-btn";
      openBtn.innerHTML = ICONS.open;
      openBtn.title = "Open";
      openBtn.addEventListener("click", onOpen);
      actions.appendChild(openBtn);
    }

    row.appendChild(mainSpan);
    row.appendChild(actions);
    list.appendChild(row);
  });
}

function renderSocials(socials) {
  const card = el("socialsCard");
  const list = el("socialsList");
  list.innerHTML = "";

  const labels = {
    linkedin: "LinkedIn", twitter: "X / Twitter", facebook: "Facebook",
    instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok",
    pinterest: "Pinterest", threads: "Threads", snapchat: "Snapchat",
    github: "GitHub", telegram: "Telegram",
  };

  let count = 0;
  Object.entries(socials).forEach(([platform, urls]) => {
    if (!urls || urls.length === 0) return;
    urls.forEach((url) => {
      count++;
      const row = document.createElement("div");
      row.className = "item-row";

      const socialItem = document.createElement("div");
      socialItem.className = "social-item";

      const pill = document.createElement("span");
      pill.className = "social-platform-pill";
      pill.textContent = labels[platform] || platform;

      const urlSpan = document.createElement("span");
      urlSpan.className = "social-url";
      urlSpan.textContent = url.replace(/^https?:\/\/(www\.)?/, "");
      urlSpan.title = url;

      socialItem.appendChild(pill);
      socialItem.appendChild(urlSpan);

      const actions = document.createElement("div");
      actions.className = "item-actions";

      const copyBtn = document.createElement("button");
      copyBtn.className = "icon-action-btn";
      copyBtn.innerHTML = ICONS.copy;
      copyBtn.title = "Copy";
      copyBtn.addEventListener("click", () => copyText(url));

      const openBtn = document.createElement("button");
      openBtn.className = "icon-action-btn";
      openBtn.innerHTML = ICONS.open;
      openBtn.title = "Visit Profile";
      openBtn.addEventListener("click", () => chrome.tabs.create({ url }));

      actions.appendChild(copyBtn);
      actions.appendChild(openBtn);

      row.appendChild(socialItem);
      row.appendChild(actions);
      list.appendChild(row);
    });
  });

  card.classList.toggle("hidden", count === 0);
}

function renderStats(r) {
  const socialCount = Object.values(r.socials).reduce((a, arr) => a + arr.length, 0);
  el("statsBar").innerHTML = `
    <div class="stat-box"><span class="stat-num">${r.pagesScanned}</span><span class="stat-label">Pages</span></div>
    <div class="stat-box"><span class="stat-num">${r.emails.length}</span><span class="stat-label">Emails</span></div>
    <div class="stat-box"><span class="stat-num">${r.phones.length}</span><span class="stat-label">Phones</span></div>
    <div class="stat-box"><span class="stat-num">${socialCount}</span><span class="stat-label">Socials</span></div>
  `;
}

function handleCardActionClick(e) {
  const btn = e.target.closest("[data-action]");
  if (!btn || !lastResult) return;
  const action = btn.getAttribute("data-action");
  if (action === "open-website") chrome.tabs.create({ url: lastResult.website });
  if (action === "copy-website") copyText(lastResult.website);
}

/* ----------------------------- Copy / Toast ----------------------------- */

function copyText(text) {
  navigator.clipboard.writeText(text).then(() => showToast("Copied to clipboard!")).catch(() => {});
}

function showToast(message = "Copied!") {
  const toast = el("toast");
  toast.textContent = message;
  toast.classList.remove("hidden");
  toast.style.animation = "none";
  // eslint-disable-next-line no-unused-expressions
  toast.offsetHeight;
  toast.style.animation = "";
  setTimeout(() => toast.classList.add("hidden"), 1400);
}

/* ----------------------------- Export & Copy Actions ----------------------------- */

function handleCopyAllEmails() {
  if (!lastResult || !lastResult.emails.length) return;
  const emailsText = lastResult.emails.map((e) => e.email).join("\n");
  copyText(emailsText);
}

function buildSummaryText(r) {
  const lines = [];
  lines.push(`Company: ${r.companyName || r.domain}`);
  lines.push(`Website: ${r.website || ""}`);
  lines.push("");

  if (r.emails.length) {
    lines.push("Emails:");
    r.emails.forEach((e) => lines.push(`- ${e.email} (${e.type})`));
    lines.push("");
  }
  if (r.phones.length) {
    lines.push("Phones:");
    r.phones.forEach((p) => lines.push(`- ${p.number}`));
    lines.push("");
  }
  if (r.whatsapp.length) {
    lines.push("WhatsApp:");
    r.whatsapp.forEach((w) => lines.push(`- ${w.number} (${w.url})`));
    lines.push("");
  }
  const socialEntries = Object.entries(r.socials).filter(([, urls]) => urls.length > 0);
  if (socialEntries.length) {
    lines.push("Social Profiles:");
    socialEntries.forEach(([platform, urls]) => {
      urls.forEach((u) => lines.push(`- ${platform}: ${u}`));
    });
    lines.push("");
  }
  if (r.addresses.length) {
    lines.push("Address:");
    r.addresses.forEach((a) => lines.push(`- ${a}`));
    lines.push("");
  }
  return lines.join("\n").trim();
}

function handleCopyAll() {
  if (!lastResult) return;
  copyText(buildSummaryText(lastResult));
}

// Security: Prevent CSV Formula / Command Injection
function csvEscape(value) {
  let s = String(value ?? "");
  // If field starts with formula triggers, escape with a leading single quote
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function resultToCsvRow(r) {
  const headers = [
    "Company Name", "Website", "Domain", "Email 1", "Email 2", "Email 3",
    "Phone 1", "Phone 2", "WhatsApp", "LinkedIn", "Facebook", "Instagram",
    "X", "YouTube", "TikTok", "Pinterest", "Telegram", "Address",
    "Google Maps", "Contact Page", "About Page", "Pages Scanned", "Scan Date",
  ];
  const row = [
    r.companyName || r.domain, r.website, r.domain,
    r.emails[0]?.email || "", r.emails[1]?.email || "", r.emails[2]?.email || "",
    r.phones[0]?.number || "", r.phones[1]?.number || "",
    r.whatsapp[0]?.url || "",
    r.socials.linkedin[0] || "", r.socials.facebook[0] || "", r.socials.instagram[0] || "",
    r.socials.twitter[0] || "", r.socials.youtube[0] || "", r.socials.tiktok[0] || "",
    r.socials.pinterest[0] || "", r.socials.telegram[0] || "",
    r.addresses[0] || "", r.maps[0] || "",
    r.contactPages[0] || "", r.aboutPages[0] || "",
    r.pagesScanned, r.scanTime,
  ];
  return { headers, row };
}

function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({ url, filename, saveAs: false }, () => {
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
}

function handleExportCsv() {
  if (!lastResult) return;
  const { headers, row } = resultToCsvRow(lastResult);
  const csv = [headers.map(csvEscape).join(","), row.map(csvEscape).join(",")].join("\n");
  downloadBlob(csv, `contact-info-${lastResult.domain || "site"}.csv`, "text/csv");
}

function handleExportJson() {
  if (!lastResult) return;
  downloadBlob(JSON.stringify(lastResult, null, 2), `contact-info-${lastResult.domain || "site"}.json`, "application/json");
}

/* ----------------------------- Lead Management ----------------------------- */

function resultToLead(r) {
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    company: r.companyName || r.domain,
    website: r.website,
    domain: r.domain,
    emails: r.emails.map((e) => e.email),
    phones: r.phones.map((p) => p.number),
    whatsapp: r.whatsapp.map((w) => w.number),
    socials: r.socials,
    addresses: r.addresses,
    contactPages: r.contactPages,
    savedAt: new Date().toISOString(),
  };
}

function getLeads() {
  return new Promise((resolve) => {
    chrome.storage.local.get({ wcf_leads: [] }, (data) => resolve(data.wcf_leads || []));
  });
}

function setLeads(leads) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ wcf_leads: leads }, () => {
      updateLeadsBadge();
      resolve();
    });
  });
}

async function handleSaveLead(isAuto = false) {
  if (!lastResult) return;
  const leads = await getLeads();
  const newLead = resultToLead(lastResult);

  // Check if domain already exists in leads; update it if so
  const existingIdx = leads.findIndex((l) => l.domain === newLead.domain || l.website === newLead.website);
  if (existingIdx >= 0) {
    leads[existingIdx] = { ...leads[existingIdx], ...newLead, id: leads[existingIdx].id };
  } else {
    leads.unshift(newLead);
  }

  await setLeads(leads);

  const saveBtn = el("saveLeadBtn");
  saveBtn.classList.add("saved");
  el("saveLeadBtnText").textContent = "Lead Saved!";
  showToast(isAuto ? "Lead auto-saved!" : "Lead saved successfully!");
}

async function renderLeadsList() {
  const leads = await getLeads();
  const query = (el("leadSearch").value || "").toLowerCase().trim();
  const sort = el("leadSort").value;

  let filtered = leads.filter((l) => {
    if (!query) return true;
    const searchable = [
      l.company,
      l.domain,
      ...(l.emails || []),
      ...(l.phones || []),
    ].join(" ").toLowerCase();
    return searchable.includes(query);
  });

  filtered = filtered.slice().sort((a, b) => {
    if (sort === "newest") return new Date(b.savedAt) - new Date(a.savedAt);
    if (sort === "oldest") return new Date(a.savedAt) - new Date(b.savedAt);
    if (sort === "az") return (a.company || "").localeCompare(b.company || "");
    return 0;
  });

  const listEl = el("leadsList");
  listEl.innerHTML = "";
  el("leadsEmpty").classList.toggle("hidden", filtered.length !== 0);

  filtered.forEach((lead) => {
    const card = document.createElement("div");
    card.className = "lead-card";

    const emailDisplay = (lead.emails && lead.emails.length) ? lead.emails.slice(0, 2).join(", ") : "No email";
    const phoneDisplay = (lead.phones && lead.phones.length) ? lead.phones.slice(0, 2).join(", ") : "";

    card.innerHTML = `
      <div class="lead-top">
        <span class="lead-name">${escapeHtml(lead.company || "Unknown")}</span>
        <span class="lead-date">${new Date(lead.savedAt).toLocaleDateString()}</span>
      </div>
      <span class="lead-domain">${escapeHtml(lead.domain || lead.website || "")}</span>
      <div class="lead-contacts-preview">
        <div>✉ ${escapeHtml(emailDisplay)}</div>
        ${phoneDisplay ? `<div>📞 ${escapeHtml(phoneDisplay)}</div>` : ""}
      </div>
      <div class="lead-card-actions">
        <button class="btn-action small" data-act="open" title="Open website">
          ${ICONS.open} <span>Visit</span>
        </button>
        <button class="btn-action small" data-act="copy" title="Copy lead info">
          ${ICONS.copy} <span>Copy</span>
        </button>
        <button class="btn-action small" data-act="delete" title="Delete lead" style="color: var(--danger);">
          ${ICONS.trash} <span>Delete</span>
        </button>
      </div>
    `;

    card.querySelector('[data-act="open"]').addEventListener("click", () => {
      if (lead.website) chrome.tabs.create({ url: lead.website });
    });

    card.querySelector('[data-act="copy"]').addEventListener("click", () => {
      const summary = [
        `Company: ${lead.company}`,
        `Website: ${lead.website}`,
        `Emails: ${(lead.emails || []).join(", ")}`,
        `Phones: ${(lead.phones || []).join(", ")}`,
      ].join("\n");
      copyText(summary);
    });

    card.querySelector('[data-act="delete"]').addEventListener("click", async () => {
      const all = await getLeads();
      await setLeads(all.filter((l) => l.id !== lead.id));
      renderLeadsList();
      showToast("Lead deleted");
    });

    listEl.appendChild(card);
  });
}

async function handleExportAllLeads() {
  const leads = await getLeads();
  if (!leads.length) {
    showToast("No leads to export");
    return;
  }
  const headers = ["Company", "Website", "Domain", "Emails", "Phones", "WhatsApp", "LinkedIn", "Instagram", "Facebook", "Address", "Saved At"];
  const rows = leads.map((l) =>
    [
      l.company,
      l.website,
      l.domain,
      (l.emails || []).join("; "),
      (l.phones || []).join("; "),
      (l.whatsapp || []).join("; "),
      l.socials?.linkedin?.[0] || "",
      l.socials?.instagram?.[0] || "",
      l.socials?.facebook?.[0] || "",
      (l.addresses || []).join("; "),
      l.savedAt,
    ]
      .map(csvEscape)
      .join(",")
  );
  const csv = [headers.map(csvEscape).join(","), ...rows].join("\n");
  downloadBlob(csv, `all-saved-leads-${new Date().toISOString().slice(0, 10)}.csv`, "text/csv");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

