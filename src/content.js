(function () {
  'use strict';

  // ================================================================
  // SELECTORS — centralized so Claude's DOM changes only need fixing
  // here, never scattered across the codebase.
  // ================================================================
  const SELECTORS = {
    // Claude replaced <main> with #main-content — keep both as fallback
    chatContainer:      '#main-content, main',
    // Legacy selector kept as last-resort fallback for older Claude builds
    messageBlocks:      [
      '[data-testid="user-message"]',      // current Claude DOM (human only — AI has none)
      '[data-testid^="chat-message-"]',    // older Claude DOM
      '[data-testid^="human-turn"]',
      '[data-testid^="ai-turn"]',
      '.font-claude-message',
      '.font-user-message',
    ].join(', '),
    humanMessage:       '[data-testid="user-message"], [data-testid*="human"], [data-testid*="user"]',
    assistantMessage:   '[data-testid*="assistant"], [data-testid*="claude"]',
    sidebar:            'nav',
    sidebarChatLinks:   'nav a[href^="/chat/"]',
    inputTextarea:      'textarea, [contenteditable="true"]',
  };

  // ================================================================
  // STORAGE — thin async wrapper around chrome.storage.local
  // ================================================================
  const Storage = {
    async get(key) {
      const result = await chrome.storage.local.get(key);
      return result[key] ?? null;
    },
    async set(key, value) {
      await chrome.storage.local.set({ [key]: value });
    },
  };

  // ================================================================
  // UTILITIES
  // ================================================================

  /** Extract the chat UUID from the current URL path. */
  function getChatId() {
    const match = window.location.pathname.match(/\/chat\/([a-f0-9-]+)/);
    return match ? match[1] : null;
  }

  /**
   * Thin DOM creation helper — avoids jQuery dependency while keeping
   * element construction readable and side-effect free.
   */
  function createElement(tag, attrs = {}, children = []) {
    const el = document.createElement(tag);
    for (const [key, val] of Object.entries(attrs)) {
      if (key === 'className') {
        el.className = val;
      } else if (key === 'style' && typeof val === 'object') {
        Object.assign(el.style, val);
      } else if (key.startsWith('on') && typeof val === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), val);
      } else {
        el.setAttribute(key, val);
      }
    }
    for (const child of children) {
      if (typeof child === 'string') {
        el.appendChild(document.createTextNode(child));
      } else if (child) {
        el.appendChild(child);
      }
    }
    return el;
  }

  // ================================================================
  // DOM HELPERS — message querying (resilient to Claude DOM changes)
  // ================================================================

  /**
   * Returns all message turn elements for the current conversation.
   *
   * Current Claude DOM (2025): There is no unified data-testid on message
   * wrappers. Human turns contain [data-testid="user-message"]; AI turns have
   * no testid. Both are plain <div> direct children of the conversation column.
   *
   * Strategy: find one [data-testid="user-message"], walk up the tree until we
   * reach the conversation column (identified as the closest ancestor whose
   * ALL direct <div> children look like message turns), then return those
   * children.
   *
   * Falls back to legacy CSS selectors for older Claude builds.
   */
  function getMessageElements() {
    const userMsg = document.querySelector('[data-testid="user-message"]');
    if (userMsg) {
      // Walk all the way up to #main-content, collecting every div whose
      // direct children are all divs AND contains both a user turn AND an AI
      // turn (identified by action-bar-retry). Pick the one with the most
      // children — that's the conversation column (e.g. 14 turns vs 2).
      let el = userMsg.parentElement;
      let bestKids = null;

      while (el && el.parentElement) {
        const parent = el.parentElement;
        const kids   = Array.from(parent.children);

        if (
          kids.length >= 2 &&
          kids.every(k => k.tagName === 'DIV') &&
          kids.some(k => k.querySelector('[data-testid="user-message"]')) &&
          kids.some(k => k.querySelector('[data-testid="action-bar-retry"]'))
        ) {
          if (!bestKids || kids.length > bestKids.length) bestKids = kids;
        }

        if (parent.id === 'main-content' || parent.id === 'root') break;
        el = parent;
      }

      if (bestKids) {
        // Filter to only real message turns — skip tool-use blocks, artifact
        // cards, and spacer divs that have neither a user-message nor a retry button
        return bestKids.filter(k =>
          k.querySelector('[data-testid="user-message"]') ||
          k.querySelector('[data-testid="action-bar-retry"]')
        );
      }

      // Fallback for single-turn conversations (no AI reply yet — no retry btn)
      // Return children of the first ancestor with ≥1 div child
      let el2 = userMsg.parentElement;
      while (el2 && el2.parentElement) {
        const parent = el2.parentElement;
        const kids   = Array.from(parent.children);
        if (kids.length >= 1 && kids.some(k => k.querySelector('[data-testid="user-message"]'))) {
          if (parent.id === 'main-content') break;
          if (!el2.parentElement.parentElement) break;
        }
        if (parent.id === 'main-content') break;
        el2 = parent;
      }
      // Return the user-message elements themselves as a last resort
      return Array.from(document.querySelectorAll('[data-testid="user-message"]'));
    }
    // Legacy fallback for older Claude DOM builds
    return Array.from(document.querySelectorAll(SELECTORS.messageBlocks));
  }

  /** True if the message element represents a human (user) turn. */
  function isHumanMessage(el) {
    return !!(
      el.querySelector('[data-testid="user-message"]') ||
      el.closest('[data-testid="user-message"]') ||
      el.closest(SELECTORS.humanMessage)
    );
  }

  // ================================================================
  // THEME DETECTION — Phase 6
  // ================================================================

  /** Inspect Claude's own theme signals and the OS preference. */
  function detectTheme() {
    const html = document.documentElement;
    const isDark = html.classList.contains('dark') ||
                   html.getAttribute('data-theme') === 'dark' ||
                   window.matchMedia('(prefers-color-scheme: dark)').matches;
    return isDark ? 'dark' : 'light';
  }

  /**
   * Write data-voyager-theme on <html> so our CSS can use attribute selectors.
   * Called on boot and whenever Claude toggles its own theme.
   */
  function applyVoyagerTheme() {
    document.documentElement.setAttribute('data-voyager-theme', detectTheme());
  }

  // ================================================================
  // CHAT EXPORT — Phase 1
  // ================================================================

  /**
   * Walk the DOM and extract all visible message blocks.
   * Role is inferred by checking whether an ancestor matches the human
   * selector (human messages sit inside a different wrapper than assistant).
   */
  function extractMessages() {
    const messageEls = getMessageElements();
    const messages = [];

    messageEls.forEach((el, index) => {
      const isHuman = isHumanMessage(el);
      const content = el.innerText?.trim() || '';

      // Capture extended thinking / reasoning blocks when present
      const thinkingEl = el.querySelector('[data-testid*="thinking"], .thinking-block, details');
      const thinking = thinkingEl?.innerText?.trim() || null;

      if (content) {
        messages.push({
          index,
          role: isHuman ? 'human' : 'assistant',
          content,
          thinking,
        });
      }
    });

    return messages;
  }

  /** Create a temporary anchor, trigger a browser download, then clean up. */
  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function exportJSON() {
    const messages = extractMessages();
    const chatId = getChatId() || 'unknown';
    const data = {
      exportedAt:    new Date().toISOString(),
      exportedBy:    'Voyager for Claude v0.1.0',
      chatId,
      messageCount:  messages.length,
      messages,
    };
    downloadFile(
      JSON.stringify(data, null, 2),
      `claude-${chatId.slice(0, 8)}-${Date.now()}.json`,
      'application/json',
    );
    showToast(`📥 Exported ${messages.length} messages as JSON`);
    console.log(`[Voyager] JSON export: ${messages.length} messages`);
  }

  function exportMarkdown() {
    const messages = extractMessages();
    const chatId = getChatId() || 'unknown';

    let md = `# Claude Chat Export\n\n`;
    md += `- **Chat ID:** ${chatId}\n`;
    md += `- **Exported:** ${new Date().toISOString()}\n`;
    md += `- **Exported by:** Voyager for Claude v0.1.0\n`;
    md += `- **Messages:** ${messages.length}\n\n---\n\n`;

    for (const msg of messages) {
      md += msg.role === 'human' ? `## 👤 Human\n\n` : `## 🤖 Claude\n\n`;
      if (msg.thinking) {
        md += `<details>\n<summary>💭 Thinking</summary>\n\n${msg.thinking}\n\n</details>\n\n`;
      }
      md += `${msg.content}\n\n---\n\n`;
    }

    downloadFile(
      md,
      `claude-${chatId.slice(0, 8)}-${Date.now()}.md`,
      'text/markdown',
    );
    showToast(`📝 Exported ${messages.length} messages as Markdown`);
    console.log(`[Voyager] Markdown export: ${messages.length} messages`);
  }

  // ================================================================
  // TOAST NOTIFICATIONS
  // ================================================================

  /**
   * Show a brief, dismissing toast at the top of the page.
   * Uses CSS classes so the animation is handled in voyager.css.
   */
  function showToast(message, duration = 2500) {
    const existing = document.getElementById('voyager-toast');
    if (existing) existing.remove();

    const toast = createElement('div', {
      id: 'voyager-toast',
      className: 'voyager-toast',
    }, [message]);

    document.body.appendChild(toast);

    // Two-frame delay ensures the browser paints the hidden state first,
    // so the transition actually plays.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => toast.classList.add('voyager-toast--visible'));
    });

    setTimeout(() => {
      toast.classList.remove('voyager-toast--visible');
      setTimeout(() => toast.remove(), 350);
    }, duration);
  }

  // ================================================================
  // TIMELINE — Phase 2
  // ================================================================

  let timelineVisible = true;
  const starredMessages = {}; // populated from storage in loadStarred()

  async function loadStarred() {
    const saved = await Storage.get('voyager_starred');
    Object.assign(starredMessages, saved || {});
  }

  function renderTimeline() {
    // Tear down any existing timeline before re-rendering
    document.getElementById('voyager-timeline')?.remove();

    if (!timelineVisible) return;

    const messages = getMessageElements();
    if (messages.length === 0) return;

    const timeline = createElement('div', {
      id: 'voyager-timeline',
      className: 'voyager-timeline',
    });

    // Vertical connector line drawn behind the dots
    const track = createElement('div', { className: 'voyager-timeline__track' });
    timeline.appendChild(track);

    messages.forEach((msg, i) => {
      const isHuman = isHumanMessage(msg);
      const chatId = getChatId();
      const starKey = `${chatId}:${i}`;
      const isStarred = !!starredMessages[starKey];

      const node = createElement('div', {
        className: [
          'voyager-timeline__node',
          isHuman ? 'voyager-timeline__node--human' : 'voyager-timeline__node--assistant',
          isStarred ? 'voyager-timeline__node--starred' : '',
        ].filter(Boolean).join(' '),
        'data-index': String(i),
      });

      // Click → smooth-scroll to message with a brief highlight ring
      node.addEventListener('click', () => {
        msg.scrollIntoView({ behavior: 'smooth', block: 'center' });
        msg.style.transition = 'outline 0.3s';
        msg.style.outline = '2px solid var(--voyager-accent, #e2a03f)';
        msg.style.outlineOffset = '4px';
        msg.style.borderRadius = '8px';
        setTimeout(() => { msg.style.outline = 'none'; }, 1500);
      });

      // Hover → preview tooltip
      node.addEventListener('mouseenter', (e) => showTimelinePreview(msg, e));
      node.addEventListener('mouseleave', hideTimelinePreview);

      // Long-press (600 ms) → toggle star; cancel if pointer leaves
      let pressTimer;
      node.addEventListener('mousedown', () => {
        pressTimer = setTimeout(() => toggleStar(chatId, i, node), 600);
      });
      node.addEventListener('mouseup',    () => clearTimeout(pressTimer));
      node.addEventListener('mouseleave', () => clearTimeout(pressTimer));

      // Stagger entrance animation so dots cascade in
      node.style.animationDelay = `${i * 30}ms`;
      timeline.appendChild(node);
    });

    document.body.appendChild(timeline);
    // Immediately highlight whichever dot is currently in view
    syncTimelineScroll();
  }

  function showTimelinePreview(msgEl, event) {
    let preview = document.getElementById('voyager-timeline-preview');
    if (!preview) {
      preview = createElement('div', {
        id: 'voyager-timeline-preview',
        className: 'voyager-timeline__preview',
      });
      document.body.appendChild(preview);
    }

    // For human turns use the specific user-message div to avoid bleeding in
    // suggested prompts, timestamps, or quick-reply buttons from the wrapper.
    // For AI turns use the first div.contents child which holds actual response text.
    const humanEl = msgEl.querySelector('[data-testid="user-message"]');
    const aiEl    = msgEl.querySelector('div.contents') || msgEl.querySelector('.group');
    const source  = humanEl || aiEl || msgEl;
    const text = source.innerText?.slice(0, 150) || '';
    preview.textContent = text + (text.length >= 150 ? '…' : '');
    preview.style.display = 'block';

    // Position the preview to the left of the timeline rail
    const rect = event.target.getBoundingClientRect();
    preview.style.top  = `${rect.top - 10}px`;
    preview.style.right = '52px';
  }

  function hideTimelinePreview() {
    const preview = document.getElementById('voyager-timeline-preview');
    if (preview) preview.style.display = 'none';
  }

  async function toggleStar(chatId, index, nodeEl) {
    const key = `${chatId}:${index}`;
    if (starredMessages[key]) {
      delete starredMessages[key];
      nodeEl.classList.remove('voyager-timeline__node--starred');
    } else {
      starredMessages[key] = { chatId, index, timestamp: Date.now() };
      nodeEl.classList.add('voyager-timeline__node--starred');
    }
    await Storage.set('voyager_starred', starredMessages);
    showToast(starredMessages[key] ? '⭐ Message starred' : '✕ Star removed');
  }

  /** Highlight the timeline dot whose message is closest to viewport centre. */
  function syncTimelineScroll() {
    const nodes    = document.querySelectorAll('.voyager-timeline__node');
    const messages = getMessageElements();
    if (nodes.length === 0 || messages.length === 0) return;

    const center = window.innerHeight / 2;
    let closestIdx  = 0;
    let closestDist = Infinity;

    messages.forEach((msg, i) => {
      const rect = msg.getBoundingClientRect();
      const dist = Math.abs(rect.top + rect.height / 2 - center);
      if (dist < closestDist) { closestDist = dist; closestIdx = i; }
    });

    nodes.forEach((n, i) => {
      n.classList.toggle('voyager-timeline__node--active', i === closestIdx);
    });
  }

  // Debounced scroll listener — avoids thrashing on every pixel scrolled
  let scrollTimeout;
  window.addEventListener('scroll', () => {
    clearTimeout(scrollTimeout);
    scrollTimeout = setTimeout(syncTimelineScroll, 50);
  }, { passive: true });

  /**
   * Watch the chat container for new child nodes so the timeline
   * re-renders automatically when a new message arrives or Claude
   * loads a conversation's history.
   * Retries every 400 ms until `main` is in the DOM (handles SPA navigation
   * where the container is rebuilt after the URL change).
   */
  function observeMessages() {
    // Try #main-content first (current Claude), fall back to <main> (legacy)
    const container = document.querySelector('#main-content') || document.querySelector('main');
    if (!container) {
      setTimeout(observeMessages, 400);
      return;
    }

    let renderTimeout;
    const observer = new MutationObserver(() => {
      clearTimeout(renderTimeout);
      renderTimeout = setTimeout(() => {
        renderTimeline();
        renderPinButtons();
      }, 300);
    });

    observer.observe(container, { childList: true, subtree: true });

    // If messages are already in the DOM (e.g. existing conversation just
    // navigated to), fire an immediate render now rather than waiting for
    // the first mutation.
    renderTimeline();
    renderPinButtons();
  }

  // ================================================================
  // FOLDER MANAGER — Phase 3
  // ================================================================

  // --- Storage helpers ---

  async function getFolders() {
    return (await Storage.get('voyager_folders')) || [];
  }

  async function saveFolders(folders) {
    await Storage.set('voyager_folders', folders);
  }

  async function createFolder(name, parentId = null) {
    const folders = await getFolders();
    const folder = {
      id:        crypto.randomUUID(),
      name,
      parentId,
      chatIds:   [],
      createdAt: Date.now(),
    };
    folders.push(folder);
    await saveFolders(folders);
    return folder;
  }

  async function deleteFolder(folderId) {
    let folders = await getFolders();
    // Collect this folder and all descendants so none are orphaned
    const toRemove = new Set();
    function collectChildren(id) {
      toRemove.add(id);
      folders.filter(f => f.parentId === id).forEach(f => collectChildren(f.id));
    }
    collectChildren(folderId);
    folders = folders.filter(f => !toRemove.has(f.id));
    await saveFolders(folders);
  }

  async function addChatToFolder(folderId, chatId) {
    const folders = await getFolders();
    const folder = folders.find(f => f.id === folderId);
    if (folder && !folder.chatIds.includes(chatId)) {
      folder.chatIds.push(chatId);
      await saveFolders(folders);
    }
  }

  async function removeChatFromFolder(folderId, chatId) {
    const folders = await getFolders();
    const folder = folders.find(f => f.id === folderId);
    if (folder) {
      folder.chatIds = folder.chatIds.filter(id => id !== chatId);
      await saveFolders(folders);
    }
  }

  // --- UI ---

  async function renderFolders() {
    document.getElementById('voyager-folders')?.remove();

    const folders = await getFolders();

    const container = createElement('div', {
      id: 'voyager-folders',
      className: 'voyager-folders',
    });

    // Header row with title + "new folder" button
    const header = createElement('div', { className: 'voyager-folders__header' }, [
      createElement('span', { className: 'voyager-folders__title' }, ['📁 Folders']),
      createElement('button', {
        className: 'voyager-folders__add-btn',
        title: 'New folder',
        onClick: async () => {
          const name = prompt('Folder name:');
          if (name?.trim()) {
            await createFolder(name.trim());
            renderFolders();
          }
        },
      }, ['+']),
    ]);
    container.appendChild(header);

    const list = createElement('div', { className: 'voyager-folders__list' });

    const rootFolders = folders.filter(f => !f.parentId);
    if (rootFolders.length === 0) {
      list.appendChild(createElement('div', { className: 'voyager-folders__empty' }, ['Drag chats here']));
    } else {
      rootFolders.forEach(f => list.appendChild(renderSingleFolder(f, folders, 0)));
    }

    container.appendChild(list);

    // Inject above everything else in the sidebar; fall back to body
    const sidebar = document.querySelector(SELECTORS.sidebar);
    if (sidebar) {
      sidebar.insertBefore(container, sidebar.firstChild);
    } else {
      document.body.appendChild(container);
    }
  }

  function renderSingleFolder(folder, allFolders, depth) {
    const children = allFolders.filter(f => f.parentId === folder.id);

    const el = createElement('div', {
      className: 'voyager-folders__folder',
      'data-folder-id': folder.id,
    });

    // Indented row with icon, name, and chat count badge
    const row = createElement('div', {
      className: 'voyager-folders__row',
      style: { paddingLeft: `${8 + depth * 16}px` },
    }, [
      createElement('span', { className: 'voyager-folders__icon' }, [children.length > 0 ? '📂' : '📁']),
      createElement('span', { className: 'voyager-folders__name' }, [folder.name]),
      createElement('span', { className: 'voyager-folders__badge' }, [
        folder.chatIds.length > 0 ? String(folder.chatIds.length) : '',
      ]),
    ]);

    // Click row to expand/collapse
    row.addEventListener('click', () => {
      el.classList.toggle('voyager-folders__folder--expanded');
    });

    // Right-click → context menu
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showFolderContextMenu(e, folder);
    });

    // Drag-over: highlight drop target
    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      row.classList.add('voyager-folders__row--dragover');
    });
    el.addEventListener('dragleave', (e) => {
      e.stopPropagation();
      row.classList.remove('voyager-folders__row--dragover');
    });
    el.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      row.classList.remove('voyager-folders__row--dragover');
      const chatId = e.dataTransfer.getData('text/plain');
      if (chatId) {
        await addChatToFolder(folder.id, chatId);
        showToast(`Chat added to "${folder.name}"`);
        renderFolders();
      }
    });

    el.appendChild(row);

    // Collapsible chat list
    const chatList = createElement('div', { className: 'voyager-folders__chats' });
    folder.chatIds.forEach(chatId => {
      const chatEl = createElement('div', {
        className: 'voyager-folders__chat-item',
        style: { paddingLeft: `${24 + depth * 16}px` },
      }, [
        createElement('span', { className: 'voyager-folders__chat-label' }, [chatId.slice(0, 12) + '…']),
        createElement('button', {
          className: 'voyager-folders__chat-remove',
          title: 'Remove',
          onClick: async (e) => {
            e.stopPropagation();
            await removeChatFromFolder(folder.id, chatId);
            renderFolders();
          },
        }, ['×']),
      ]);
      // Clicking the chat item navigates to that conversation
      chatEl.addEventListener('click', () => {
        window.location.href = `/chat/${chatId}`;
      });
      chatList.appendChild(chatEl);
    });
    el.appendChild(chatList);

    // Recursively render subfolders
    children.forEach(child => {
      el.appendChild(renderSingleFolder(child, allFolders, depth + 1));
    });

    return el;
  }

  function showFolderContextMenu(event, folder) {
    document.getElementById('voyager-ctx-menu')?.remove();

    const menu = createElement('div', {
      id: 'voyager-ctx-menu',
      className: 'voyager-context-menu',
      style: { top: `${event.clientY}px`, left: `${event.clientX}px` },
    });

    const items = [
      { label: '✏️ Rename', action: async () => {
        const name = prompt('New name:', folder.name);
        if (name?.trim()) {
          const folders = await getFolders();
          const f = folders.find(x => x.id === folder.id);
          if (f) { f.name = name.trim(); await saveFolders(folders); renderFolders(); }
        }
      }},
      { label: '📁 New subfolder', action: async () => {
        const name = prompt('Subfolder name:');
        if (name?.trim()) { await createFolder(name.trim(), folder.id); renderFolders(); }
      }},
      { label: '🗑️ Delete', action: async () => {
        if (confirm(`Delete "${folder.name}" and all subfolders?`)) {
          await deleteFolder(folder.id);
          renderFolders();
        }
      }},
    ];

    items.forEach(({ label, action }) => {
      menu.appendChild(createElement('div', {
        className: 'voyager-context-menu__item',
        onClick: () => { action(); menu.remove(); },
      }, [label]));
    });

    document.body.appendChild(menu);

    // Dismiss on next outside click without triggering the click that opened it
    setTimeout(() => {
      document.addEventListener('click', () => menu.remove(), { once: true });
    }, 0);
  }

  // --- Drag & drop for sidebar chat links ---

  function enableSidebarDragDrop() {
    const chatLinks = document.querySelectorAll(SELECTORS.sidebarChatLinks);
    chatLinks.forEach(link => {
      if (link.dataset.voyagerDraggable) return; // already wired
      link.dataset.voyagerDraggable = 'true';
      link.setAttribute('draggable', 'true');

      link.addEventListener('dragstart', (e) => {
        const match = link.href?.match(/\/chat\/([a-f0-9-]+)/);
        const chatId = match?.[1];
        if (chatId) {
          e.dataTransfer.setData('text/plain', chatId);
          link.classList.add('voyager-dragging');
        }
      });

      link.addEventListener('dragend', () => {
        link.classList.remove('voyager-dragging');
      });
    });
  }

  /**
   * Re-run enableSidebarDragDrop whenever Claude loads more chats
   * into the sidebar (infinite scroll / lazy loading).
   */
  function observeSidebar() {
    const sidebar = document.querySelector(SELECTORS.sidebar);
    if (!sidebar) return;

    const observer = new MutationObserver(() => {
      enableSidebarDragDrop();
    });
    observer.observe(sidebar, { childList: true, subtree: true });
    enableSidebarDragDrop(); // initial pass
  }

  // ================================================================
  // PROMPT VAULT — Phase 4
  // ================================================================

  // --- Storage helpers ---

  async function getPrompts() {
    return (await Storage.get('voyager_prompts')) || [];
  }

  async function savePromptToStorage(prompt) {
    const prompts = await getPrompts();
    prompts.unshift({
      id:        crypto.randomUUID(),
      title:     prompt.title,
      content:   prompt.content,
      tags:      prompt.tags || [],
      createdAt: Date.now(),
    });
    await Storage.set('voyager_prompts', prompts);
  }

  async function updatePromptInStorage(id, updates) {
    const prompts = await getPrompts();
    const idx = prompts.findIndex(p => p.id === id);
    if (idx !== -1) {
      prompts[idx] = { ...prompts[idx], ...updates };
      await Storage.set('voyager_prompts', prompts);
    }
  }

  async function deletePromptFromStorage(id) {
    const prompts = await getPrompts();
    await Storage.set('voyager_prompts', prompts.filter(p => p.id !== id));
  }

  // --- Panel state ---

  let vaultOpen = false;

  function toggleVault() {
    vaultOpen = !vaultOpen;
    if (vaultOpen) {
      renderVault();
    } else {
      document.getElementById('voyager-vault')?.remove();
      document.getElementById('voyager-vault-overlay')?.remove();
    }
  }

  // --- Panel rendering ---

  async function renderVault(searchQuery = '', filterTag = null) {
    document.getElementById('voyager-vault')?.remove();
    document.getElementById('voyager-vault-overlay')?.remove();

    let prompts = await getPrompts();

    // Real-time search across title, content, and tags
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      prompts = prompts.filter(p =>
        p.title.toLowerCase().includes(q) ||
        p.content.toLowerCase().includes(q) ||
        p.tags.some(t => t.toLowerCase().includes(q))
      );
    }

    if (filterTag) {
      prompts = prompts.filter(p => p.tags.includes(filterTag));
    }

    // Dim background overlay — click it to close
    const overlay = createElement('div', {
      id: 'voyager-vault-overlay',
      className: 'voyager-vault-overlay',
      onClick: toggleVault,
    });
    document.body.appendChild(overlay);

    const panel = createElement('div', {
      id: 'voyager-vault',
      className: 'voyager-vault',
    });

    // Header
    panel.appendChild(createElement('div', { className: 'voyager-vault__header' }, [
      createElement('h2', { className: 'voyager-vault__title' }, ['💾 Prompt Vault']),
      createElement('button', { className: 'voyager-vault__close', onClick: toggleVault }, ['×']),
    ]));

    // Search
    const searchInput = createElement('input', {
      type: 'text',
      className: 'voyager-vault__search',
      placeholder: 'Search prompts...',
      value: searchQuery,
    });
    let searchTimeout;
    searchInput.addEventListener('input', (e) => {
      clearTimeout(searchTimeout);
      searchTimeout = setTimeout(() => renderVault(e.target.value, filterTag), 200);
    });
    panel.appendChild(searchInput);

    // Tag cloud (built from the full unfiltered set so tags never disappear while filtering)
    const allPrompts = await getPrompts();
    const allTags = [...new Set(allPrompts.flatMap(p => p.tags))].sort();
    if (allTags.length > 0) {
      const tagCloud = createElement('div', { className: 'voyager-vault__tags' });
      tagCloud.appendChild(createElement('button', {
        className: `voyager-vault__tag ${!filterTag ? 'voyager-vault__tag--active' : ''}`,
        onClick: () => renderVault(searchQuery, null),
      }, ['All']));
      allTags.forEach(tag => {
        tagCloud.appendChild(createElement('button', {
          className: `voyager-vault__tag ${filterTag === tag ? 'voyager-vault__tag--active' : ''}`,
          onClick: () => renderVault(searchQuery, filterTag === tag ? null : tag),
        }, [tag]));
      });
      panel.appendChild(tagCloud);
    }

    // Action buttons
    panel.appendChild(createElement('div', { className: 'voyager-vault__actions' }, [
      createElement('button', {
        className: 'voyager-vault__action-btn',
        onClick: () => showPromptForm(),
      }, ['+ New Prompt']),
      createElement('button', {
        className: 'voyager-vault__action-btn',
        onClick: exportPrompts,
      }, ['📤 Export']),
      createElement('button', {
        className: 'voyager-vault__action-btn',
        onClick: importPrompts,
      }, ['📥 Import']),
    ]));

    // Prompt list
    const list = createElement('div', { className: 'voyager-vault__list' });

    if (prompts.length === 0) {
      list.appendChild(createElement('div', { className: 'voyager-vault__empty' }, [
        searchQuery || filterTag ? 'No prompts match your search.' : 'No saved prompts yet.',
      ]));
    }

    prompts.forEach(prompt => list.appendChild(buildPromptCard(prompt, searchQuery, filterTag)));

    panel.appendChild(list);
    document.body.appendChild(panel);

    // Trigger CSS slide-in after a frame so the initial transform is painted first
    requestAnimationFrame(() => {
      panel.classList.add('voyager-vault--open');
      overlay.classList.add('voyager-vault-overlay--visible');
    });

    // Autofocus search so the user can start typing immediately
    searchInput.focus();
  }

  /** Build a single prompt card element — extracted to keep renderVault under 40 lines. */
  function buildPromptCard(prompt, searchQuery, filterTag) {
    const card = createElement('div', { className: 'voyager-vault__card' });

    const titleRow = createElement('div', { className: 'voyager-vault__card-header' }, [
      createElement('span', { className: 'voyager-vault__card-title' }, [prompt.title]),
      createElement('div', { className: 'voyager-vault__card-actions' }, [
        createElement('button', {
          title: 'Copy', className: 'voyager-vault__card-btn',
          onClick: (e) => {
            e.stopPropagation();
            navigator.clipboard.writeText(prompt.content);
            showToast('📋 Copied to clipboard');
          },
        }, ['📋']),
        createElement('button', {
          title: 'Paste into chat', className: 'voyager-vault__card-btn',
          onClick: (e) => { e.stopPropagation(); pasteIntoChat(prompt.content); },
        }, ['📨']),
        createElement('button', {
          title: 'Edit', className: 'voyager-vault__card-btn',
          onClick: (e) => { e.stopPropagation(); showPromptForm(prompt); },
        }, ['✏️']),
        createElement('button', {
          title: 'Delete', className: 'voyager-vault__card-btn',
          onClick: async (e) => {
            e.stopPropagation();
            if (confirm(`Delete "${prompt.title}"?`)) {
              await deletePromptFromStorage(prompt.id);
              renderVault(searchQuery, filterTag);
            }
          },
        }, ['🗑️']),
      ]),
    ]);

    const preview = createElement('div', { className: 'voyager-vault__card-preview' }, [
      prompt.content.slice(0, 120) + (prompt.content.length > 120 ? '…' : ''),
    ]);

    const tagRow = createElement('div', { className: 'voyager-vault__card-tags' });
    prompt.tags.forEach(tag => {
      tagRow.appendChild(createElement('span', { className: 'voyager-vault__card-tag' }, [tag]));
    });

    card.appendChild(titleRow);
    card.appendChild(preview);
    if (prompt.tags.length > 0) card.appendChild(tagRow);
    return card;
  }

  // --- Add / edit form ---

  function showPromptForm(existing = null) {
    document.getElementById('voyager-prompt-form')?.remove();

    const modal = createElement('div', {
      id: 'voyager-prompt-form',
      className: 'voyager-vault__form-overlay',
    });

    const form = createElement('div', { className: 'voyager-vault__form' });

    const titleInput = createElement('input', {
      type: 'text',
      className: 'voyager-vault__form-input',
      placeholder: 'Prompt title',
      value: existing?.title || '',
    });

    const contentInput = createElement('textarea', {
      className: 'voyager-vault__form-textarea',
      placeholder: 'Prompt content...',
      rows: '8',
    });
    contentInput.value = existing?.content || '';

    const tagsInput = createElement('input', {
      type: 'text',
      className: 'voyager-vault__form-input',
      placeholder: 'Tags (comma-separated)',
      value: existing?.tags?.join(', ') || '',
    });

    const btnRow = createElement('div', { className: 'voyager-vault__form-buttons' }, [
      createElement('button', {
        className: 'voyager-vault__form-cancel',
        onClick: () => modal.remove(),
      }, ['Cancel']),
      createElement('button', {
        className: 'voyager-vault__form-save',
        onClick: async () => {
          const title   = titleInput.value.trim();
          const content = contentInput.value.trim();
          const tags    = tagsInput.value.split(',').map(t => t.trim()).filter(Boolean);
          if (!title || !content) { showToast('Title and content required'); return; }

          if (existing) {
            await updatePromptInStorage(existing.id, { title, content, tags });
            showToast('✅ Prompt updated');
          } else {
            await savePromptToStorage({ title, content, tags });
            showToast('✅ Prompt saved');
          }
          modal.remove();
          renderVault();
        },
      }, [existing ? 'Update' : 'Save']),
    ]);

    form.appendChild(createElement('h3', {}, [existing ? 'Edit Prompt' : 'New Prompt']));
    form.appendChild(titleInput);
    form.appendChild(contentInput);
    form.appendChild(tagsInput);
    form.appendChild(btnRow);
    modal.appendChild(form);
    document.body.appendChild(modal);
    titleInput.focus();
  }

  // --- Paste into Claude's input ---

  function pasteIntoChat(text) {
    const input = document.querySelector(SELECTORS.inputTextarea);
    if (!input) { showToast('Could not find chat input'); return; }

    if (input.tagName === 'TEXTAREA') {
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      // contenteditable div (Claude's current editor)
      input.focus();
      input.textContent = text;
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    showToast('📨 Pasted into chat');
    toggleVault();
  }

  // --- Import / Export ---

  async function exportPrompts() {
    const prompts = await getPrompts();
    downloadFile(
      JSON.stringify(prompts, null, 2),
      `voyager-prompts-${Date.now()}.json`,
      'application/json',
    );
    showToast(`📤 Exported ${prompts.length} prompts`);
  }

  function importPrompts() {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json';
    fileInput.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const imported = JSON.parse(text);
        if (!Array.isArray(imported)) throw new Error('Invalid format');

        const existing = await getPrompts();
        const newPrompts = imported.map(p => ({
          id:        crypto.randomUUID(),
          title:     p.title   || 'Untitled',
          content:   p.content || '',
          tags:      p.tags    || [],
          createdAt: p.createdAt || Date.now(),
        }));

        await Storage.set('voyager_prompts', [...newPrompts, ...existing]);
        showToast(`📥 Imported ${newPrompts.length} prompts`);
        renderVault();
      } catch (err) {
        showToast('Import failed: invalid JSON');
        console.error('[Voyager] Import error:', err);
      }
    });
    fileInput.click();
  }

  // ================================================================
  // WIDTH ADJUSTER — Phase 5
  // ================================================================

  let widthControlVisible = false;

  function toggleWidthControl() {
    widthControlVisible = !widthControlVisible;
    const existing = document.getElementById('voyager-width-control');
    if (existing) { existing.remove(); return; }
    if (!widthControlVisible) return;
    renderWidthControl();
  }

  async function renderWidthControl() {
    const settings = (await Storage.get('voyager_settings')) || {};
    let currentWidth = settings.chatWidth || 800;

    const container = createElement('div', {
      id: 'voyager-width-control',
      className: 'voyager-width-control',
    });

    const label = createElement('span', { className: 'voyager-width-control__label' }, [`${currentWidth}px`]);

    const slider = createElement('input', {
      type:      'range',
      min:       '400',
      max:       '1400',
      step:      '50',
      value:     String(currentWidth),
      className: 'voyager-width-control__slider',
    });

    // Live preview while dragging
    slider.addEventListener('input', (e) => {
      currentWidth = parseInt(e.target.value, 10);
      label.textContent = `${currentWidth}px`;
      applyChatWidth(currentWidth);
    });

    // Persist only when the user releases the thumb
    slider.addEventListener('change', async () => {
      const s = (await Storage.get('voyager_settings')) || {};
      s.chatWidth = currentWidth;
      await Storage.set('voyager_settings', s);
    });

    container.appendChild(createElement('span', {}, ['↔']));
    container.appendChild(slider);
    container.appendChild(label);

    document.body.appendChild(container);
  }

  /**
   * Inject a <style> tag that overrides Claude's max-width utility classes.
   * Centralised here so a single selector change fixes everything.
   */
  function applyChatWidth(width) {
    let styleEl = document.getElementById('voyager-width-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'voyager-width-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `
      [class*="max-w-3xl"],
      [class*="max-w-"][class*="mx-auto"],
      .mx-auto.w-full {
        max-width: ${width}px !important;
      }
    `;
  }

  /** Re-apply persisted chat width immediately on page load. */
  async function initWidthFromSettings() {
    const settings = (await Storage.get('voyager_settings')) || {};
    if (settings.chatWidth && settings.chatWidth !== 800) {
      applyChatWidth(settings.chatWidth);
    }
  }

  // ================================================================
  // PIN MANAGER
  // ================================================================

  let pinsVisible = false;

  // --- Storage helpers ---

  async function getPins(chatId) {
    const all = (await Storage.get('voyager_pins')) || {};
    return all[chatId] || [];
  }

  async function savePins(chatId, pins) {
    const all = (await Storage.get('voyager_pins')) || {};
    all[chatId] = pins;
    await Storage.set('voyager_pins', all);
  }

  async function addPin(chatId, pin) {
    const pins = await getPins(chatId);
    pins.unshift(pin);
    await savePins(chatId, pins);
  }

  async function removePin(chatId, pinId) {
    const pins = await getPins(chatId);
    await savePins(chatId, pins.filter(p => p.id !== pinId));
  }

  // --- Pin buttons on messages ---

  /**
   * Inject a hover-activated 📌 button onto every message turn.
   * Idempotent — skips messages already wired.
   */
  async function renderPinButtons() {
    const messages = getMessageElements();
    if (messages.length === 0) return;

    const chatId = getChatId();
    const pins   = chatId ? await getPins(chatId) : [];
    const pinnedByIndex = new Map(pins.map(p => [p.index, p]));

    messages.forEach((msg, i) => {
      // Update active state on already-wired buttons without re-injecting
      if (msg.dataset.voyagerPinWired) {
        const btn = msg.querySelector('.voyager-pin-btn');
        if (btn) btn.classList.toggle('voyager-pin-btn--active', pinnedByIndex.has(i));
        return;
      }

      msg.dataset.voyagerPinWired = 'true';
      // Needed so absolute-positioned pin button works correctly
      if (getComputedStyle(msg).position === 'static') msg.style.position = 'relative';

      const isPinned = pinnedByIndex.has(i);
      const btn = createElement('button', {
        className: `voyager-pin-btn${isPinned ? ' voyager-pin-btn--active' : ''}`,
        title: 'Pin this message (holds it in the pin panel for quick reference)',
      }, ['📌']);

      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const cid    = getChatId();
        const current = await getPins(cid);
        const existing = current.find(p => p.index === i);

        if (existing) {
          await removePin(cid, existing.id);
          btn.classList.remove('voyager-pin-btn--active');
          showToast('📌 Unpinned');
        } else {
          const content = msg.innerText?.trim().slice(0, 600) || '';
          await addPin(cid, {
            id:       crypto.randomUUID(),
            index:    i,
            role:     isHumanMessage(msg) ? 'human' : 'assistant',
            content,
            pinnedAt: Date.now(),
          });
          btn.classList.add('voyager-pin-btn--active');
          showToast('📌 Pinned');
        }

        if (pinsVisible) renderPinsPanel();
      });

      msg.appendChild(btn);
    });
  }

  // --- Pins panel ---

  function togglePinsPanel() {
    pinsVisible = !pinsVisible;
    if (pinsVisible) {
      renderPinsPanel();
    } else {
      const panel = document.getElementById('voyager-pins-panel');
      if (panel) {
        panel.classList.remove('voyager-pins-panel--open');
        setTimeout(() => panel.remove(), 320);
      }
    }
  }

  async function renderPinsPanel() {
    document.getElementById('voyager-pins-panel')?.remove();
    if (!pinsVisible) return;

    const chatId = getChatId();
    const pins   = chatId ? await getPins(chatId) : [];

    const panel = createElement('div', {
      id: 'voyager-pins-panel',
      className: 'voyager-pins-panel',
    });

    // Header
    panel.appendChild(createElement('div', { className: 'voyager-pins-panel__header' }, [
      createElement('span', { className: 'voyager-pins-panel__title' }, ['📌 Pinned']),
      createElement('span', { className: 'voyager-pins-panel__count' }, [String(pins.length)]),
      createElement('button', {
        className: 'voyager-pins-panel__close',
        title: 'Close',
        onClick: togglePinsPanel,
      }, ['×']),
    ]));

    // Pin list
    const list = createElement('div', { className: 'voyager-pins-panel__list' });
    if (pins.length === 0) {
      list.appendChild(createElement('div', { className: 'voyager-pins-panel__empty' }, [
        'Hover over any message and click 📌 to pin it here for quick reference.',
      ]));
    } else {
      pins.forEach(pin => list.appendChild(buildPinCard(pin, chatId)));
    }
    panel.appendChild(list);

    document.body.appendChild(panel);
    requestAnimationFrame(() => panel.classList.add('voyager-pins-panel--open'));
  }

  /** Build a single pinned-message card. */
  function buildPinCard(pin, chatId) {
    const card = createElement('div', { className: 'voyager-pins-panel__card' });

    // Role label + unpin button
    card.appendChild(createElement('div', { className: 'voyager-pins-panel__card-meta' }, [
      createElement('span', { className: 'voyager-pins-panel__card-role' }, [
        pin.role === 'human' ? '👤 You' : '🤖 Claude',
      ]),
      createElement('button', {
        className: 'voyager-pins-panel__card-unpin',
        title: 'Unpin',
        onClick: async (e) => {
          e.stopPropagation();
          await removePin(chatId, pin.id);
          // Remove active class from the message's pin button
          const messages = getMessageElements();
          const msg = messages[pin.index];
          if (msg) msg.querySelector('.voyager-pin-btn')?.classList.remove('voyager-pin-btn--active');
          renderPinsPanel();
        },
      }, ['×']),
    ]));

    card.appendChild(createElement('p', { className: 'voyager-pins-panel__card-text' }, [
      pin.content.length > 220 ? pin.content.slice(0, 220) + '…' : pin.content,
    ]));

    // Click card → scroll to original message
    card.addEventListener('click', (e) => {
      if (e.target.closest('.voyager-pins-panel__card-unpin')) return;
      const messages = getMessageElements();
      const msg = messages[pin.index];
      if (msg) {
        msg.scrollIntoView({ behavior: 'smooth', block: 'center' });
        msg.style.outline    = '2px solid var(--voyager-accent, #e2a03f)';
        msg.style.outlineOffset = '4px';
        msg.style.borderRadius  = '8px';
        setTimeout(() => { msg.style.outline = 'none'; }, 1500);
      }
    });

    return card;
  }

  // ================================================================
  // TOOLBAR
  // ================================================================

  /** Button definitions — each later phase wires up the click handlers. */
  const TOOLBAR_BUTTONS = [
    { icon: '📥', title: 'Export JSON (Alt+E)',      id: 'voyager-btn-export-json' },
    { icon: '📝', title: 'Export Markdown (Alt+M)',  id: 'voyager-btn-export-md'   },
    { icon: '💾', title: 'Prompt Vault (Alt+P)',     id: 'voyager-btn-prompts'     },
    { icon: '📌', title: 'Pin Panel (Alt+I)',        id: 'voyager-btn-pins'        },
    { icon: '⟐',  title: 'Toggle Timeline (Alt+T)', id: 'voyager-btn-timeline'    },
    { icon: '↔',  title: 'Adjust Width (Alt+W)',     id: 'voyager-btn-width'       },
    { icon: '⚙️', title: 'Settings',                 id: 'voyager-btn-settings'    },
  ];

  function createToolbar() {
    if (document.getElementById('voyager-toolbar')) return;

    const toolbar = createElement('div', {
      id: 'voyager-toolbar',
      className: 'voyager-toolbar',
    });

    for (const { icon, title, id } of TOOLBAR_BUTTONS) {
      const btn = createElement('button', {
        className: 'voyager-toolbar__btn',
        title,
        id,
      }, [icon]);
      toolbar.appendChild(btn);
    }

    document.body.appendChild(toolbar);
    console.log('[Voyager] Toolbar injected');
  }

  /** Attach all button click handlers. Called after toolbar is in the DOM. */
  function wireToolbarButtons() {
    document.getElementById('voyager-btn-export-json')?.addEventListener('click', exportJSON);
    document.getElementById('voyager-btn-export-md')?.addEventListener('click', exportMarkdown);
    document.getElementById('voyager-btn-timeline')?.addEventListener('click', () => {
      timelineVisible = !timelineVisible;
      renderTimeline();
    });
    document.getElementById('voyager-btn-prompts')?.addEventListener('click', toggleVault);
    document.getElementById('voyager-btn-pins')?.addEventListener('click', togglePinsPanel);
    document.getElementById('voyager-btn-width')?.addEventListener('click', toggleWidthControl);
    document.getElementById('voyager-btn-settings')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' });
    });
  }

  // ================================================================
  // KEYBOARD SHORTCUTS
  // ================================================================

  function registerKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      // Guard: ignore if user is typing in an input / contenteditable
      const tag = document.activeElement?.tagName;
      const isEditing = tag === 'TEXTAREA' || tag === 'INPUT'
        || document.activeElement?.isContentEditable;

      if (!e.altKey || isEditing) return;

      if (e.key === 'e') { e.preventDefault(); exportJSON(); }
      if (e.key === 'm') { e.preventDefault(); exportMarkdown(); }
      if (e.key === 't') { e.preventDefault(); timelineVisible = !timelineVisible; renderTimeline(); }
      if (e.key === 'p') { e.preventDefault(); toggleVault(); }
      if (e.key === 'i') { e.preventDefault(); togglePinsPanel(); }
      if (e.key === 'w') { e.preventDefault(); toggleWidthControl(); }
    });
  }

  // ================================================================
  // SPA NAVIGATION — Phase 6
  // ================================================================

  /**
   * Claude is a single-page app. Patch history.pushState / replaceState so
   * we know when the user navigates to a different conversation and can
   * re-render features that depend on the current chat's DOM.
   */
  function watchNavigation() {
    let lastPath = location.pathname;

    const origPush    = history.pushState.bind(history);
    const origReplace = history.replaceState.bind(history);

    history.pushState = function (...args) {
      origPush(...args);
      handleNavigation();
    };
    history.replaceState = function (...args) {
      origReplace(...args);
      handleNavigation();
    };
    window.addEventListener('popstate', handleNavigation);

    function handleNavigation() {
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        console.log('[Voyager] Route changed:', lastPath);
        // Give Claude 500 ms to paint the new conversation DOM,
        // then re-attach the message observer (Claude may have rebuilt main)
        setTimeout(() => {
          observeMessages();
          enableSidebarDragDrop();
        }, 500);
      }
    }
  }

  // ================================================================
  // INIT
  // ================================================================

  async function init() {
    console.log('[Voyager] Initializing...');

    // Apply theme before any elements are injected so colors are correct
    applyVoyagerTheme();
    // Re-apply if Claude's theme toggles or OS preference changes
    new MutationObserver(applyVoyagerTheme).observe(document.documentElement, {
      attributes: true, attributeFilter: ['class', 'data-theme'],
    });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyVoyagerTheme);

    createToolbar();
    wireToolbarButtons();
    registerKeyboardShortcuts();
    await loadStarred();
    renderTimeline();
    observeMessages();
    await renderFolders();
    observeSidebar();
    await initWidthFromSettings();
    watchNavigation();

    console.log('[Voyager] Ready ✓');
  }

  // Boot as soon as the DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
