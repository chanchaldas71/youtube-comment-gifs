// A GIF or sticker is stored in the comment as a short code: [gif:GIPHY_ID]
const CODE = /\[gif:([A-Za-z0-9]+)\]/g;
const CATEGORIES = ["Trending", "LOL", "Wow", "Sad", "Love", "Marvel", "Anime", "Dance"];
const PAGE = 24;
const settings = { giphyKey: "", size: "medium", rating: "pg", hoverPlay: false };
const saved = { favorites: [], recent: [] };

const media = (id, file) => `https://media.giphy.com/media/${id}/${file}`;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const button = (className, textContent, onclick) =>
  el("button", { type: "button", className, textContent, onclick });

const codesIn = value => [...value.matchAll(CODE)].map(m => m[1]).slice(0, 4);

// ---------- Showing GIFs in posted comments ----------
function commentImage(id) {
  const still = media(id, "200_s.gif");
  const moving = media(id, "200.gif");
  const img = el("img", {
    src: settings.hoverPlay ? still : moving,
    alt: "GIF",
    title: "Click to enlarge",
    loading: "lazy"
  });
  if (settings.hoverPlay) {
    img.onmouseenter = () => { img.src = moving; };
    img.onmouseleave = () => { img.src = still; };
  }
  img.onclick = event => {
    event.stopPropagation();
    enlarge(id);
  };
  return img;
}

function renderComment(text) {
  const raw = text.textContent;
  const ids = codesIn(raw);
  // YouTube reuses comment elements, so compare with what is already shown.
  let box = text.parentElement.querySelector(":scope > .ytg-gifs");
  if (box ? box.ytgRaw === raw : !ids.length) return;
  box?.remove();
  text.classList.remove("ytg-hidden");
  if (!ids.length) return;

  box = el("div", { className: `ytg-gifs ytg-${settings.size}` });
  box.ytgRaw = raw;

  // Show a copy of the text without the codes. The original stays untouched.
  const copy = text.cloneNode(true);
  copy.removeAttribute("id");
  copy.classList.add("ytg-text");
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    walker.currentNode.nodeValue = walker.currentNode.nodeValue.replace(CODE, "");
  }
  if (copy.textContent.trim()) box.append(copy);

  box.append(...ids.map(commentImage));
  text.classList.add("ytg-hidden");
  text.after(box);
}

// ---------- Click to enlarge ----------
function enlarge(id) {
  document.querySelector(".ytg-overlay")?.remove();
  const link = `https://giphy.com/gifs/${id}`;
  const close = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey, true);
  };
  const onKey = event => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close();
  };
  const copy = button("ytg-chip", "Copy link", async () => {
    try {
      await navigator.clipboard.writeText(link);
      copy.textContent = "Copied!";
    } catch {
      prompt("Copy this link:", link);
    }
  });
  const overlay = el("div", { className: "ytg-overlay" },
    el("img", { src: media(id, "giphy.gif"), alt: "GIF" }),
    el("div", {}, copy, button("ytg-chip", "Close", close)));
  overlay.onclick = event => { if (event.target === overlay) close(); };
  document.addEventListener("keydown", onKey, true);
  document.body.append(overlay);
}

// ---------- Editing the comment box ----------
function insertCode(commentBox, id) {
  const editor = commentBox.querySelector("#contenteditable-root");
  if (!editor) return;
  editor.focus();
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  // execCommand fires the input events YouTube needs to enable "Comment".
  document.execCommand("insertText", false, ` [gif:${id}] `);
}

function removeCode(commentBox, id) {
  const editor = commentBox.querySelector("#contenteditable-root");
  const code = `[gif:${id}]`;
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const start = walker.currentNode.nodeValue.indexOf(code);
    if (start < 0) continue;
    editor.focus();
    const range = document.createRange();
    range.setStart(walker.currentNode, start);
    range.setEnd(walker.currentNode, start + code.length);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    document.execCommand("delete");
    return;
  }
}

// ---------- Preview before posting ----------
function updatePreview(commentBox) {
  const preview = commentBox.querySelector(".ytg-preview");
  const editor = commentBox.querySelector("#contenteditable-root");
  if (!preview || !editor) return;
  const ids = codesIn(editor.textContent);
  if (preview.dataset.key === ids.join(",")) return;
  preview.dataset.key = ids.join(",");
  preview.replaceChildren(...ids.map(id => {
    const remove = button("ytg-corner", "✕", () => {
      removeCode(commentBox, id);
      updatePreview(commentBox);
    });
    remove.title = "Remove";
    return el("div", { className: "ytg-cell" },
      el("img", { src: media(id, "100.gif"), alt: "Selected GIF" }), remove);
  }));
}

// ---------- GIF picker ----------
function createPicker(commentBox) {
  const input = el("input", { type: "search", placeholder: "Search GIPHY" });
  const tabs = el("div", { className: "ytg-row" });
  const chips = el("div", { className: "ytg-row" });
  const status = el("div", { className: "ytg-status" });
  const grid = el("div", { className: "ytg-grid" });
  const panel = el("div", { className: "ytg-panel", hidden: true },
    tabs, input, chips, status, grid,
    el("div", { className: "ytg-credit", textContent: "Powered by GIPHY" }));

  let tab = "gifs", timer, latest = 0, offset = 0, busy = false, done = false;
  const isLocal = () => tab === "favorites" || tab === "recent";

  const tabButtons = [["gifs", "GIFs"], ["stickers", "Stickers"],
    ["favorites", "★ Favorites"], ["recent", "Recent"]].map(([name, label]) => {
    const b = button("ytg-chip", label, () => {
      tab = name;
      input.value = "";
      load();
    });
    b.dataset.tab = name;
    return b;
  });
  tabs.append(...tabButtons);

  chips.append(...CATEGORIES.map(name => button("ytg-chip", name, () => {
    input.value = name === "Trending" ? "" : name;
    load();
  })));

  async function pick(item) {
    insertCode(commentBox, item.id);
    updatePreview(commentBox);
    panel.hidden = true;
    saved.recent = [item, ...saved.recent.filter(g => g.id !== item.id)].slice(0, 20);
    await chrome.storage.local.set({ recent: saved.recent });
  }

  function cell({ id, title }) {
    const isFavorite = () => saved.favorites.some(g => g.id === id);
    const choose = button("ytg-pick", "", () => pick({ id, title }));
    choose.title = title || "GIF";
    choose.append(el("img", { src: media(id, "100.gif"), alt: title || "GIF", loading: "lazy" }));
    const star = button("ytg-corner", isFavorite() ? "★" : "☆", async () => {
      saved.favorites = isFavorite()
        ? saved.favorites.filter(g => g.id !== id)
        : [{ id, title }, ...saved.favorites];
      star.textContent = isFavorite() ? "★" : "☆";
      await chrome.storage.local.set({ favorites: saved.favorites });
      if (tab === "favorites") load();
    });
    star.title = "Favorite";
    return el("div", { className: "ytg-cell" }, choose, star);
  }

  // Favorites and Recent come from your browser, so they use no API calls.
  async function load(more = false) {
    if (more && (busy || done || isLocal())) return;
    const request = ++latest;
    if (!more) {
      offset = 0;
      done = false;
      busy = false;
      grid.replaceChildren();
      grid.scrollTop = 0;
    }
    for (const b of tabButtons) b.classList.toggle("ytg-active", b.dataset.tab === tab);
    input.hidden = chips.hidden = isLocal();

    if (isLocal()) {
      const list = saved[tab];
      status.textContent = list.length ? ""
        : tab === "favorites" ? "Star a GIF to keep it here." : "GIFs you use appear here.";
      grid.replaceChildren(...list.map(cell));
      return;
    }
    if (!settings.giphyKey) {
      status.textContent = "Add your GIPHY API key in this extension's options page.";
      return;
    }

    const query = input.value.trim();
    const params = new URLSearchParams({
      api_key: settings.giphyKey, limit: PAGE, offset, rating: settings.rating
    });
    if (query) params.set("q", query);
    busy = true;
    status.textContent = "Loading…";
    try {
      const res = await fetch(`https://api.giphy.com/v1/${tab}/${query ? "search" : "trending"}?${params}`);
      if (!res.ok) {
        throw new Error(res.status === 429 ? "Hourly limit reached. Try again later."
          : `GIPHY error ${res.status}. Check your API key.`);
      }
      const { data } = await res.json();
      if (request !== latest) return; // a newer request has started
      offset += data.length;
      done = data.length < PAGE;
      status.textContent = offset ? "" : "Nothing found.";
      grid.append(...data.map(cell));
    } catch (error) {
      if (request === latest) status.textContent = error.message;
    }
    if (request === latest) busy = false;
  }

  // Load more when you scroll near the bottom.
  grid.addEventListener("scroll", () => {
    if (grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 60) load(true);
  });
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(load, 600); // wait for typing to stop, saves API calls
  });
  // Stop YouTube keyboard shortcuts while typing here.
  for (const type of ["keydown", "keyup", "keypress"]) {
    panel.addEventListener(type, e => {
      if (e.type === "keydown" && e.key === "Escape") panel.hidden = true;
      e.stopPropagation();
    });
  }

  const toggle = button("ytg-toggle", "GIF", () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) {
      load();
      if (!input.hidden) input.focus();
    }
  });
  toggle.title = "Add a GIF (Alt+G)";
  return { toggle, panel };
}

function addButton(commentBox) {
  if (commentBox.querySelector(".ytg-toggle")) return;
  if (!commentBox.querySelector("#contenteditable-root")) return;
  const { toggle, panel } = createPicker(commentBox);
  commentBox.append(el("div", { className: "ytg-preview" }), toggle, panel);
  commentBox.addEventListener("input", () => updatePreview(commentBox));
}

// ---------- Keyboard shortcut: Alt+G ----------
const visible = node => node.getClientRects().length > 0;

document.addEventListener("keydown", event => {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.code !== "KeyG") return;
  event.preventDefault();
  event.stopPropagation();
  const open = () => {
    scan();
    const boxes = [...document.querySelectorAll("ytd-commentbox")].filter(visible);
    const box = boxes.find(b => b.contains(document.activeElement)) || boxes[0];
    box?.querySelector(".ytg-toggle")?.click();
    return Boolean(box);
  };
  if (open()) return;
  // The main comment box is only created after clicking "Add a comment".
  const placeholder = [...document.querySelectorAll("#placeholder-area")].find(visible);
  if (placeholder) {
    placeholder.click();
    setTimeout(open, 400);
  }
}, true);

// ---------- Watch the page (YouTube loads comments dynamically) ----------
let scheduled = false;
function scan() {
  scheduled = false;
  document.querySelectorAll("ytd-commentbox").forEach(box => {
    addButton(box);
    updatePreview(box);
  });
  document.querySelectorAll(
    "ytd-comment-view-model #content-text, ytd-comment-renderer #content-text"
  ).forEach(renderComment);
}

chrome.storage.onChanged.addListener(changes => {
  for (const [name, { newValue }] of Object.entries(changes)) {
    if (name in settings) settings[name] = newValue;
    if (name in saved) saved[name] = newValue || [];
  }
  if (changes.size || changes.hoverPlay) {
    document.querySelectorAll(".ytg-gifs").forEach(box => box.remove());
    scan();
  }
});

chrome.storage.local.get({ ...settings, ...saved }).then(stored => {
  for (const name in settings) settings[name] = stored[name];
  for (const name in saved) saved[name] = stored[name];
  new MutationObserver(() => {
    if (!scheduled) {
      scheduled = true;
      setTimeout(scan, 300);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  scan();
});
