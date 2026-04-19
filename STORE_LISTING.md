# Chrome Web Store Listing Guide — Voyager for Claude

Use this file when filling in the Chrome Web Store Developer Dashboard.

---

## Basic Info

| Field | Value |
|-------|-------|
| **Extension name** | Voyager for Claude |
| **Version** | 1.0.0 |
| **Category** | Productivity |
| **Language** | English |

---

## Short Description (132 chars max)

```
Timeline navigation, smart folders, prompt vault, chat export & adjustable width for Claude.ai.
```

---

## Full Description (copy-paste into the store)

```
Voyager transforms your Claude.ai experience with five powerful productivity features — all stored 100% locally, zero data collection.

📊 INTERACTIVE TIMELINE
A visual dot-timeline on the right edge of every conversation. Click any dot to instantly jump to that message. Hover to preview the content. Long-press to star important messages for later.

📁 SMART FOLDERS
Organise your Claude conversations into drag-and-drop folders right in the sidebar. Create nested subfolders, rename and delete with a right-click, and navigate directly to any saved chat.

💾 PROMPT VAULT
Save your best prompts with titles and tags. Search and filter your library instantly. One click to copy or paste directly into the chat box. Import and export as JSON for backup and sharing across devices.

📥 CHAT EXPORT
Export any conversation as formatted Markdown or structured JSON. Captures full message content including thinking / reasoning blocks. Perfect for documentation, sharing, or archiving.

↔ ADJUSTABLE CHAT WIDTH
Drag a slider to set your preferred reading width anywhere from 400px to 1400px. Your setting is remembered across sessions.

📌 PIN MODE
Pin any message or response for constant reference. Pinned messages appear in a slide-in side panel so you can refer back to them at any time without scrolling.

————————————————
PRIVACY
• All data stored locally in your browser (chrome.storage.local)
• No external servers, no analytics, no telemetry
• Only activates on claude.ai — no access to any other site
• Open source — inspect every line of code

KEYBOARD SHORTCUTS
Alt+E — Export JSON
Alt+M — Export Markdown
Alt+T — Toggle Timeline
Alt+P — Open Prompt Vault
Alt+W — Toggle Width Control
Alt+I — Open Pin Panel

COMPATIBILITY
Chrome, Edge, Brave, Arc, Vivaldi, Opera (any Chromium-based browser)
```

---

## Privacy Policy URL

Host `privacy-policy.html` (included in this folder) on GitHub Pages, then paste the URL here.

**Steps:**
1. Push this repo to GitHub (e.g. `github.com/YOUR_USERNAME/voyager-for-claude`)
2. Go to repo Settings → Pages → Source: main branch → `/` (root)
3. Your privacy policy URL will be: `https://YOUR_USERNAME.github.io/voyager-for-claude/privacy-policy.html`
4. Paste that URL into the Chrome Web Store "Privacy policy URL" field

---

## Store Icon

Use `src/icons/icon-128.png` — already 128×128, meets the requirement.

---

## Screenshots (Required: at least 1, max 5)

Size: **1280×800** or **640×400** pixels (Chrome requires exactly one of these two sizes)

Suggested screenshots to take (open Claude.ai with the extension active):

| # | What to capture | How |
|---|----------------|-----|
| 1 | Timeline dots visible on right edge of a long conversation | Open any multi-message chat |
| 2 | Prompt Vault panel open with saved prompts | Click 💾 button in toolbar |
| 3 | Folder manager in sidebar with folders and chats | Click 📁 in toolbar, create a folder |
| 4 | Pin panel open showing a pinned message | Pin a message, click 📌 |
| 5 | Options page showing all settings | Open via ⚙️ button |

**Tool to take store-quality screenshots:** Use Chrome's built-in screenshot (`Ctrl+Shift+P` → "Capture full size screenshot") or a tool like Screely (screely.com) to add a nice browser frame.

---

## Promotional Tile (Optional but recommended)

**Small promo tile:** 440×280 px
**Marquee tile:** 1400×560 px

Suggested content: dark background (#1b1b2f), gold accent (#e2a03f), logo + tagline "Supercharge Claude.ai"

---

## Submission Checklist

- [ ] Privacy policy hosted and URL ready
- [ ] At least 1 screenshot at 1280×800 or 640×400
- [ ] ZIP file: `voyager-for-claude-v1.0.0.zip` (in this folder)
- [ ] Category set to **Productivity**
- [ ] Single purpose description written (timeline + folders + prompt vault for claude.ai)
- [ ] No remote code execution (✓ — no eval, no remote scripts)
- [ ] No unused permissions (✓ — only `storage` + host_permissions for claude.ai)

---

## Permission Justifications (needed during submission)

Chrome may ask you to justify each permission. Use these:

| Permission | Justification |
|------------|--------------|
| `storage` | Saves user folders, starred messages, saved prompts, pinned messages, and settings locally in the browser. No remote storage is used. |
| `host_permissions: https://claude.ai/*` | Required to inject the Voyager interface (timeline, toolbar, folder sidebar) into the Claude.ai web app. The extension only activates on claude.ai and has no access to any other website. |

---

## After Submission

- Review typically takes 1–3 business days for new extensions
- If rejected, check the rejection reason in the developer dashboard email
- Common rejections: missing privacy policy URL, screenshots wrong size, description mentions competitor products
