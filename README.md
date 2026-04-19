# Voyager for Claude

> Supercharge your Claude experience: timeline, folders, prompt vault, and chat export.

## Features

### 📊 Interactive Timeline
Navigate conversations visually. Click message dots to jump, hover to preview, long-press to star.

### 📁 Smart Folders
Organize conversations with drag & drop. Create nested subfolders. Right-click for quick actions.

### 💾 Prompt Vault
Save, tag, search, and reuse your best prompts. Import/export as JSON for backup and sharing.

### 📥 Chat Export
One-click export to JSON or Markdown. Preserves thinking/reasoning blocks.

### ↔ Adjustable Width
Customize your reading width from 400px to 1400px.

## Install

1. Download or clone this repository
2. Open `chrome://extensions` in Chrome (or any Chromium browser)
3. Enable **Developer mode** (toggle in top-right)
4. Click **Load unpacked**
5. Select the `voyager-claude` folder
6. Navigate to [claude.ai](https://claude.ai) — Voyager activates automatically

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| Alt+E | Export JSON |
| Alt+M | Export Markdown |
| Alt+T | Toggle Timeline |
| Alt+P | Open Prompt Vault |
| Alt+W | Toggle Width Control |

## Privacy

- All data stored locally in your browser (`chrome.storage.local`)
- No external servers, no data collection, no analytics
- Only accesses `claude.ai` — no other sites

## Tech

- Chrome Extension Manifest V3
- Vanilla JavaScript (no frameworks)
- No build step — load directly as unpacked extension

## Compatibility

Works on all Chromium-based browsers: Chrome, Edge, Brave, Arc, Vivaldi, Opera.

## License

MIT
