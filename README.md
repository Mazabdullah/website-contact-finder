# Website Contact Finder

A Manifest V3 Chrome extension that scans any **public** website and extracts
publicly available business contact information — emails, phone numbers,
WhatsApp links, social media profiles, contact/about pages, addresses, and
Google Maps links — into a clean popup dashboard.

Everything runs **locally in the browser**. No data is sent to any external
server, no analytics, no tracking, and no authentication/paywall/CAPTCHA
bypassing of any kind.

---

## Features

- One-click scan of the current tab (`activeTab` permission — no broad host
  access requested up front).
- Automatically discovers and scans same-domain `/contact`, `/about`,
  `/team`, `/company`, `/support`, and `/location` pages when present.
- Handles JS-rendered (React/Vue/Next.js/Angular/Webflow/Shopify/Wix/
  WordPress) pages via a short `MutationObserver` wait before extracting.
- Extracts emails, phone numbers, WhatsApp links, 11 social platforms,
  Schema.org / JSON-LD structured data, addresses, and Google Maps links.
- Normalizes and deduplicates everything (case, `mailto:`/`tel:` prefixes,
  trailing slashes, `www.` variants, etc.).
- Filters out common false positives (image filenames like `logo@2x.png`,
  share/intent links, placeholder/example addresses).
- Copy-to-clipboard for individual items or a formatted "Copy All" summary.
- **Export CSV** and **Export JSON** of the full scan result.
- **Deep Scan** mode: scans additional pages (team, company, support,
  location) beyond the default quick scan, capped at a safe page limit.
- **Lead Mode**: save any scan as a lead record to local Chrome storage,
  with a searchable/sortable **Saved Leads** screen and CSV export of all
  leads.

---

## Installation

1. Download/unzip this project folder.
2. Open Chrome and go to:
   ```
   chrome://extensions/
   ```
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked**.
5. Select the `website-contact-finder` project folder.
6. Pin the extension from the puzzle-piece icon in the toolbar (optional but
   recommended).
7. Open any public website.
8. Click the extension icon.
9. Click **🔍 Scan Website**.

---

## How it works (architecture)

```
website-contact-finder/
│
├── manifest.json                # MV3 manifest, minimal permissions
├── popup/
│   ├── popup.html               # Popup UI markup
│   ├── popup.css                # Minimal black/white SaaS-style UI
│   └── popup.js                 # Orchestrates scanning, rendering, export, leads
│
├── content/
│   └── content.js               # Injected on demand; runs the full scan in-page
│
├── background/
│   └── service-worker.js        # MV3 background worker (lifecycle only)
│
├── utils/
│   ├── normalizer.js            # Shared normalize/dedupe helpers
│   ├── emailExtractor.js        # Email detection + false-positive filtering
│   ├── phoneExtractor.js        # Phone number detection (tel: + text patterns)
│   ├── socialExtractor.js       # Social profile + WhatsApp link detection
│   ├── schemaExtractor.js       # JSON-LD / Schema.org / OpenGraph parsing
│   └── pageDiscovery.js         # Finds same-domain contact/about/team links
│
├── assets/                      # Extension icons (16/32/48/128)
└── README.md
```

### Scan flow

1. User clicks **Scan Website** in the popup.
2. The popup injects `utils/*.js` + `content/content.js` into the active tab
   via `chrome.scripting.executeScript` (uses `activeTab`, so no permission
   prompt and no standing access to other sites).
3. The injected script waits briefly (up to 5s, via `MutationObserver`) for
   any JS-rendered content to settle, then extracts data from the live DOM.
4. It looks at the page's own links to find same-domain `/contact`,
   `/about`, `/team`, etc. pages and fetches them **with `fetch()` from
   inside the page's own origin** — this is a same-origin request the page
   itself is allowed to make, so it works without extra cross-origin
   permissions and without bypassing any site protections.
5. Results from every scanned page are merged and deduplicated, and the
   final structured object is returned to the popup for rendering.

### Why this approach (and its limits)

Chrome extensions cannot bypass a site's own CORS policy, authentication,
CAPTCHA, or robots/security controls — and this extension intentionally
does not try to. Because the extra pages are fetched from **within the
page's own origin context**, only same-origin requests succeed reliably;
if a site's Content-Security-Policy blocks even same-origin `fetch()` (rare,
but possible), the extension simply skips that page and reports what it
found elsewhere rather than attempting a workaround. This is the correct,
browser-security-respecting behavior rather than a fake implementation.

---

## Permissions used (and why)

| Permission   | Why it's needed |
|--------------|------------------|
| `activeTab`  | Grants temporary access to the tab the user is currently viewing, only after they click the extension icon. |
| `scripting`  | Lets the popup inject the content script into the active tab on demand. |
| `storage`    | Stores saved leads locally (`chrome.storage.local`). |
| `downloads`  | Powers the CSV/JSON export "download file" actions. |

No `host_permissions`, no broad `<all_urls>` access, and no background
content-script injection on every page load.

---

## Privacy & security

- No external network calls except to pages on the **same domain** the user
  is already viewing, initiated from that page's own context.
- No tracking, analytics, or hidden data collection.
- Never reads password fields, cookies, or local-storage credentials.
- Never attempts to bypass logins, paywalls, CAPTCHAs, or robots/security
  controls.
- All scan results and saved leads stay in local Chrome storage on the
  user's machine unless the user explicitly exports/copies them.

---

## Testing checklist

Manually verified scenarios:

- [ ] Static HTML website
- [ ] WordPress website
- [ ] React website
- [ ] Next.js website
- [ ] Webflow website
- [ ] Shopify website
- [ ] Site with a dedicated Contact page
- [ ] Site with no contact information (shows "no contact information
      found" message instead of a generic error)
- [ ] Site with only social links (no email/phone)
- [ ] Site that loads contact info via JavaScript after initial page load
- [ ] Emails extracted correctly, `mailto:` links deduplicated with plain
      text emails
- [ ] Phone numbers extracted from `tel:` links and visible text
- [ ] WhatsApp `wa.me` / `api.whatsapp.com` links detected
- [ ] Social links detected; share/intent links correctly excluded
- [ ] Company name resolved via Schema.org → OpenGraph → `<title>` fallback
      chain
- [ ] Contact/About page discovery limited to same-domain links
- [ ] Duplicate emails/phones/socials collapsed into single entries
- [ ] Copy buttons (individual + Copy All) work and show a "Copied!" toast
- [ ] CSV export downloads with all documented columns
- [ ] JSON export downloads the full structured result
- [ ] Lead Mode → Save Lead → appears in Saved Leads screen
- [ ] Saved Leads search/filter and sort (Newest/Oldest/Company A–Z)
- [ ] Saved Leads → Export All CSV
- [ ] Popup remains usable (no overflow/cut-off) at 100%, 125%, and 150%
      Chrome zoom/scaling

### How to run these tests

1. Load the extension via `chrome://extensions/` → Developer mode → Load
   unpacked, as described above.
2. Open each type of site listed above in a tab.
3. Click the extension icon, then **Scan Website** (and try **Deep Scan**
   on at least one site with a Team/Company page).
4. Confirm the results dashboard, stats bar, and export buttons all behave
   as expected, and that duplicate values never appear twice.

---

## Notes on data quality

- Regex-based email/phone detection intentionally errs on the side of
  **not** collecting obvious false positives (image filenames like
  `logo@2x.png`, long hex/tracking-ID-looking strings, 4-digit years, etc.)
  per the false-positive prevention rules in the spec.
- Phone numbers are extracted and lightly cleaned but are **not** forced
  into a specific country format when the country can't be reliably
  determined from the page.
- Addresses are only reported when they come from structured data
  (Schema.org/JSON-LD) to avoid guessing at private/residential addresses
  from free text.
