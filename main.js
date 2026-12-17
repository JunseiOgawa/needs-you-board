"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => NeedsYouPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian = require("obsidian");

// src/cards.ts
var DONE = "\u5B8C\u4E86";
var STATUSES = ["\u672A\u7740\u624B", "\u9032\u884C\u4E2D", "\u30EC\u30D3\u30E5\u30FC\u5F85\u3061", DONE];
var PRIORITY_LABEL = { 1: "\u4ECA\u3059\u3050", 2: "\u4ECA\u9031\u4E2D", 3: "\u6642\u9593\u304C\u3042\u308B\u3068\u304D" };
var TASK = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)(.)(\]\s+)(.*)$/;
var FENCE = /^\s*(?:>\s*)*(`{3,}|~{3,})/;
function findTasks(text) {
  const tasks = [];
  const lines = text.split("\n");
  let fence = "";
  let start = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
    if (end > 0) start = end + 1;
  }
  for (let i = start; i < lines.length; i++) {
    const raw = (lines[i] ?? "").replace(/\r$/, "");
    const f = FENCE.exec(raw)?.[1];
    if (fence) {
      if (f && f[0] === fence[0] && f.length >= fence.length) fence = "";
      continue;
    }
    if (f) {
      fence = f;
      continue;
    }
    const m = TASK.exec(raw);
    if (m) tasks.push({ line: i, raw, text: m[4] ?? "", done: m[2] !== " " });
  }
  return tasks;
}
function toggleTask(text, task) {
  const lines = text.split("\n");
  const line = lines[task.line];
  if (line === void 0 || line.replace(/\r$/, "") !== task.raw) return null;
  lines[task.line] = line.replace(TASK, (_all, a, _mark, b, rest) => a + (task.done ? " " : "x") + b + rest);
  return lines.join("\n");
}
var str = (v) => typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : v instanceof Date ? v.toISOString().slice(0, 10) : "";
function toCard(path, mtime, props, text) {
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
  const product = str(props.product);
  const p = Number(props.priority);
  return {
    path,
    product,
    title: product && name.startsWith(product + " ") ? name.slice(product.length + 1) : name,
    priority: p === 1 || p === 2 ? p : 3,
    status: str(props.status) || "\u672A\u7740\u624B",
    next: str(props.next),
    created: str(props.created),
    mtime,
    tasks: findTasks(text)
  };
}
function sortOpen(cards) {
  return cards.filter((c) => c.status !== DONE).sort((a, b) => a.priority - b.priority || a.created.localeCompare(b.created) || a.path.localeCompare(b.path));
}
function sortDone(cards) {
  return cards.filter((c) => c.status === DONE).sort((a, b) => b.mtime - a.mtime);
}
function nextStep(card) {
  const plain = (s) => s.replace(/!?\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*`]/g, "");
  const started = card.tasks.some((t) => t.done);
  const first = card.tasks.find((t) => !t.done);
  if (started) return first ? plain(first.text) : "\u5168\u90E8\u30C1\u30A7\u30C3\u30AF\u6E08\u307F";
  return card.next || (first ? plain(first.text) : "");
}
function body(text) {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").replace(/^\s*# .*(\r?\n|$)/, "");
}
function doneMessage(text) {
  const part = /^## 終わったら[ \t]*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(text)?.[1] ?? "";
  return part.split(/\r?\n/).filter((l) => /^\s*>/.test(l)).map((l) => l.replace(/^\s*>\s?/, "")).join("\n").trim();
}
function sections(text) {
  const out = [{ heading: "", text: "" }];
  let fence = "";
  for (const line of body(text).split(/\r?\n/)) {
    const f = FENCE.exec(line)?.[1];
    if (fence) {
      if (f && f[0] === fence[0] && f.length >= fence.length) fence = "";
    } else if (f) {
      fence = f;
    } else if (/^## /.test(line)) {
      out.push({ heading: line.slice(3).replace(/[*`]/g, "").trim(), text: "" });
      continue;
    }
    const last = out[out.length - 1];
    if (last) last.text += line + "\n";
  }
  return out.filter((s) => s.text.trim());
}
function fenceLinks(text) {
  let fence = "";
  return text.split("\n").map((line) => {
    const f = FENCE.exec(line)?.[1];
    if (fence) {
      if (f && f[0] === fence[0] && f.length >= fence.length) fence = "";
      return line;
    }
    if (f) {
      fence = f;
      return line;
    }
    return line.split(/(`+[^`]*`+)/).map((part, i) => i % 2 ? part : part.replace(/(^|[^<(["'=])(https?:\/\/[^\s<>"'`)\]、。，．「」『』（）【】［］〈〉《》｛｝！？：；]+)(?=[、。，．「」『』（）【】［］〈〉《》｛｝！？：；])/g, "$1<$2>")).join("");
  }).join("\n");
}

// src/main.ts
var VIEW = "needs-you-board";
var TITLE = "\u81EA\u5206\u306E\u756A";
var ASK_COMMAND = "agent-client:open-new-chat-view";
var PLACES = [
  { id: "left", icon: "panel-left", label: "\u5DE6\u306E\u30B5\u30A4\u30C9\u30D0\u30FC\u306B\u51FA\u3059" },
  { id: "right", icon: "panel-right", label: "\u53F3\u306E\u30B5\u30A4\u30C9\u30D0\u30FC\u306B\u51FA\u3059" },
  { id: "bottom", icon: "panel-bottom", label: "\u4E0B\u306B\u51FA\u3059" }
];
var DEFAULTS = { folder: "\u30DC\u30FC\u30C9/\u30AB\u30FC\u30C9", hideFolder: true };
var NeedsYouPlugin = class extends import_obsidian.Plugin {
  constructor() {
    super(...arguments);
    this.settings = DEFAULTS;
    this.cards = [];
    this.statusBar = null;
    this.hideSheet = null;
    this.loadId = 0;
    this.reloadSoon = (0, import_obsidian.debounce)(() => void this.reload(), 150, true);
    // ---- ファイル一覧でカードのフォルダを隠す ----
    this.hideSoon = (0, import_obsidian.debounce)(() => this.applyHide(), 150, true);
  }
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.registerView(VIEW, (leaf) => new BoardView(leaf, this));
    this.addSettingTab(new BoardSettings(this.app, this));
    this.addRibbonIcon("list-checks", TITLE, () => this.toggle());
    this.addCommand({ id: "toggle", name: `${TITLE}\u3092\u958B\u304F\u30FB\u9589\u3058\u308B`, callback: () => this.toggle() });
    for (const p of PLACES) this.addCommand({ id: "open-" + p.id, name: `${TITLE}\u3092${p.label}`, callback: () => this.openAt(p.id) });
    this.statusBar = this.addStatusBarItem();
    this.statusBar.addClass("mod-clickable", "nyb-status");
    this.statusBar.setAttribute("aria-label", TITLE);
    this.statusBar.setAttribute("data-tooltip-position", "top");
    this.registerDomEvent(this.statusBar, "click", () => this.toggle());
    this.app.workspace.onLayoutReady(() => {
      const changed = (path) => {
        if (this.inFolder(path)) this.reloadSoon();
      };
      this.registerEvent(this.app.metadataCache.on("changed", (f) => changed(f.path)));
      const moved = (...paths) => {
        paths.forEach(changed);
        this.hideSoon();
      };
      this.registerEvent(this.app.vault.on("create", (f) => moved(f.path)));
      this.registerEvent(this.app.vault.on("delete", (f) => moved(f.path)));
      this.registerEvent(this.app.vault.on("rename", (f, old) => moved(f.path, old)));
      this.applyHide();
      void this.reload();
      if (!this.app.loadLocalStorage("needs-you-board-place")) void this.openAt("right");
    });
  }
  onunload() {
    this.clearHide();
  }
  async saveSettings() {
    await this.saveData(this.settings);
    this.applyHide();
    await this.reload();
  }
  // ---- カード ----
  inFolder(path) {
    return path === this.settings.folder || path.startsWith(this.settings.folder + "/");
  }
  async reload() {
    const id = ++this.loadId;
    const folder = this.app.vault.getAbstractFileByPath(this.settings.folder);
    const files = folder instanceof import_obsidian.TFolder ? folder.children.filter((f) => f instanceof import_obsidian.TFile && f.extension === "md") : [];
    const cards = await Promise.all(files.map(async (f) => toCard(f.path, f.stat.mtime, this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}, await this.app.vault.cachedRead(f))));
    if (id !== this.loadId) return;
    this.cards = cards;
    this.drawStatusBar();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
      if (leaf.view instanceof BoardView) await leaf.view.draw();
    }
  }
  drawStatusBar() {
    if (!this.statusBar) return;
    const open = sortOpen(this.cards);
    this.statusBar.empty();
    (0, import_obsidian.setIcon)(this.statusBar.createSpan({ cls: "nyb-status-icon" }), "list-checks");
    this.statusBar.createSpan({ text: `${TITLE} ${open.length}` });
  }
  // ---- 場所 ----
  place() {
    const saved = this.app.loadLocalStorage("needs-you-board-place");
    return saved === "left" || saved === "bottom" ? saved : "right";
  }
  placeMenu() {
    const menu = new import_obsidian.Menu();
    for (const p of PLACES) {
      menu.addItem((i) => i.setTitle(p.label).setIcon(p.icon).setChecked(this.place() === p.id).onClick(() => void this.openAt(p.id)));
    }
    return menu;
  }
  async openAt(place) {
    const ws = this.app.workspace;
    let leaf;
    const old = ws.getLeavesOfType(VIEW);
    if (place === "left") leaf = ws.getLeftLeaf(false);
    else if (place === "right") leaf = ws.getRightLeaf(false);
    else leaf = ws.createLeafBySplit(this.noteLeaf() ?? ws.getLeaf("tab"), "horizontal", false);
    if (!leaf) return;
    await leaf.setViewState({ type: VIEW, active: true });
    for (const l of old) l.detach();
    if (place === "bottom") shrink(leaf);
    this.app.saveLocalStorage("needs-you-board-place", place);
    await ws.revealLeaf(leaf);
  }
  async toggle() {
    const ws = this.app.workspace;
    const leaf = ws.getLeavesOfType(VIEW)[0];
    if (!leaf) return this.openAt(this.place());
    const shown = leaf.view.containerEl.isShown();
    if (!shown) return ws.revealLeaf(leaf);
    const root = leaf.getRoot();
    if (root === ws.leftSplit) ws.leftSplit.collapse();
    else if (root === ws.rightSplit) ws.rightSplit.collapse();
    else leaf.detach();
  }
  /** ノートを出してよい中央の枠。チャットやこの一覧の枠は使わない */
  noteLeaf(path) {
    const ws = this.app.workspace;
    const all = [];
    ws.iterateRootLeaves((l) => {
      if (l.view.getViewType() !== VIEW) all.push(l);
    });
    const same = path ? all.find((l) => l.getViewState().state?.file === path) : void 0;
    if (same) return same;
    const recent = ws.getMostRecentLeaf();
    return (recent && all.includes(recent) ? recent : all[0]) ?? null;
  }
  async openNote(path) {
    const ws = this.app.workspace;
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof import_obsidian.TFile)) return false;
    let leaf = this.noteLeaf(path);
    if (leaf) {
      const state = leaf.getViewState();
      const same = state.state?.file === path;
      const reusable = !state.pinned && (state.type === "markdown" || state.type === "empty");
      if (!same && !reusable) leaf = ws.createLeafInParent(leaf.parent, -1);
    } else {
      leaf = ws.getLeaf("split", "vertical");
    }
    await leaf.openFile(file, { active: true });
    return true;
  }
  /** カードを開いてから Agent Client の新しいチャットを出す。開いているノートはチャットに自動で渡る */
  async ask(card) {
    if (!await this.openNote(card.path)) return;
    const commands = this.app.commands;
    if (!commands?.executeCommandById(ASK_COMMAND)) {
      new import_obsidian.Notice("Agent Client \u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093\u3002\u30AB\u30FC\u30C9\u3092\u958B\u3044\u305F\u306E\u3067\u3001\u3044\u3064\u3082\u306E\u30A8\u30FC\u30B8\u30A7\u30F3\u30C8\u3067\u8CEA\u554F\u3057\u3066\u304F\u3060\u3055\u3044\u3002");
    }
  }
  /** 完了にして、押し間違いを戻せる通知を出す */
  async finish(card) {
    const file = this.app.vault.getAbstractFileByPath(card.path);
    if (!(file instanceof import_obsidian.TFile)) return;
    const message = doneMessage(await this.app.vault.cachedRead(file));
    await this.setProp(card, "status", DONE);
    const notice = new import_obsidian.Notice(createFragment((f) => {
      f.createDiv({ text: `\u300C${card.title}\u300D\u3092\u5B8C\u4E86\u306B\u3057\u307E\u3057\u305F\u3002` });
      const row = f.createDiv({ cls: "nyb-notice" });
      row.createEl("button", { text: "\u5143\u306B\u623B\u3059" }).addEventListener("click", () => {
        notice.hide();
        void this.setProp(card, "status", card.status);
      });
      if (message) row.createEl("button", { text: "\u5831\u544A\u6587\u3092\u30B3\u30D4\u30FC" }).addEventListener("click", () => copy(message));
    }), 8e3);
  }
  async setProp(card, key, value) {
    const file = this.app.vault.getAbstractFileByPath(card.path);
    if (!(file instanceof import_obsidian.TFile)) return;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      fm[key] = value;
    });
  }
  clearHide() {
    if (!this.hideSheet) return;
    const sheet = this.hideSheet;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    this.hideSheet = null;
  }
  applyHide() {
    this.clearHide();
    if (!this.settings.hideFolder || !this.settings.folder) return;
    let target = this.app.vault.getAbstractFileByPath(this.settings.folder);
    while (target?.parent && !target.parent.isRoot() && target.parent.children.length === 1) target = target.parent;
    if (!(target instanceof import_obsidian.TFolder)) return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`.nav-folder:has(> .nav-folder-title[data-path="${CSS.escape(target.path)}"]) { display: none; }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    this.hideSheet = sheet;
  }
};
function shrink(leaf) {
  const tabs = leaf.parent;
  const items = tabs.parent?.children;
  if (items?.length !== 2) return;
  items[0]?.setDimension?.(65);
  items[1]?.setDimension?.(35);
}
var WIDE = 640;
var FOLDED = ["\u80CC\u666F", "\u7D42\u308F\u3063\u305F\u3089", "\u8CEA\u554F\u30E1\u30E2"];
var BoardView = class extends import_obsidian.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.navigation = false;
    // open や close は Obsidian の画面が内部で使う名前なので、ここの変数名にしない
    this.selected = null;
    this.showDone = false;
    this.folded = new Set(FOLDED);
    this.scrolls = /* @__PURE__ */ new Map();
    this.wide = false;
    this.nextFocus = null;
    this.rendered = null;
    this.drawId = 0;
    this.icon = "list-checks";
  }
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return TITLE;
  }
  async onOpen() {
    this.contentEl.addClass("nyb");
    const saved = this.app.loadLocalStorage("needs-you-board-folded");
    if (Array.isArray(saved)) this.folded = new Set(saved.filter((v) => typeof v === "string"));
    this.registerDomEvent(this.contentEl, "click", (e) => {
      const a = e.target.closest("a.internal-link");
      if (!a) return;
      e.preventDefault();
      void this.app.workspace.openLinkText(a.getAttribute("data-href") ?? "", this.selected ?? "", "tab");
    });
    this.registerDomEvent(this.contentEl, "keydown", (e) => {
      if (e.key === "Escape" && this.selected && !this.wide) this.select(null);
    });
    await this.draw();
  }
  async onClose() {
    this.drawId++;
    this.rendered?.unload();
    this.rendered = null;
  }
  onResize() {
    if (this.contentEl.clientWidth >= WIDE !== this.wide) void this.draw();
  }
  select(path) {
    this.nextFocus = path ? "detail" : this.selected;
    if (path) this.scrolls.delete("detail");
    this.selected = path;
    void this.draw();
  }
  async draw() {
    const id = ++this.drawId;
    const component = new import_obsidian.Component();
    component.load();
    this.wide = this.contentEl.clientWidth >= WIDE;
    const open = sortOpen(this.plugin.cards);
    const done = sortDone(this.plugin.cards);
    const picked = this.plugin.cards.find((c) => c.path === this.selected);
    if (!picked) this.selected = null;
    const current = picked ?? (this.wide ? open[0] : void 0);
    const root = createDiv({ cls: "nyb-root" });
    root.toggleClass("is-wide", this.wide);
    if (this.wide || !current) this.drawList(root, open, done, current);
    if (current) {
      const pane = root.createDiv({ cls: "nyb-detail", attr: { "data-scroll": "detail", "data-focus": "detail", tabindex: "-1" } });
      try {
        await this.drawDetail(pane, current, component);
      } catch (e) {
        console.error("needs-you-board", e);
        pane.createDiv({ cls: "nyb-empty", text: "\u3053\u306E\u30AB\u30FC\u30C9\u3092\u8868\u793A\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u30CE\u30FC\u30C8\u3092\u958B\u3044\u3066\u4E2D\u8EAB\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002" });
      }
    }
    if (id !== this.drawId) {
      component.unload();
      return;
    }
    this.contentEl.querySelectorAll("[data-scroll]").forEach((el) => this.scrolls.set(el.dataset.scroll ?? "", el.scrollTop));
    if (this.nextFocus === "detail") this.scrolls.delete("detail");
    const active = this.contentEl.contains(document.activeElement) ? document.activeElement.dataset.focus : void 0;
    const focus = this.nextFocus ?? active;
    this.nextFocus = null;
    this.rendered?.unload();
    this.rendered = component;
    this.contentEl.empty();
    this.contentEl.append(root);
    root.querySelectorAll("[data-scroll]").forEach((el) => {
      el.scrollTop = this.scrolls.get(el.dataset.scroll ?? "") ?? 0;
    });
    if (focus) root.querySelector(`[data-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }
  // ---- 一覧 ----
  drawList(root, open, done, current) {
    const pane = root.createDiv({ cls: "nyb-list", attr: { "data-scroll": "list" } });
    const place = pane.createEl("button", { cls: "nyb-place clickable-icon", attr: { "aria-label": "\u7F6E\u304D\u5834\u6240\u3092\u5909\u3048\u308B", "data-focus": "place" } });
    (0, import_obsidian.setIcon)(place, "panel-right");
    place.addEventListener("click", (e) => this.plugin.placeMenu().showAtMouseEvent(e));
    for (const p of [1, 2, 3]) {
      const group = open.filter((c) => c.priority === p);
      if (!group.length) continue;
      pane.createEl("h3", { cls: "nyb-group", text: PRIORITY_LABEL[p] });
      for (const card of group) this.drawRow(pane, card, card === current);
    }
    if (!open.length) {
      const { folder } = this.plugin.settings;
      const found = this.app.vault.getAbstractFileByPath(folder) instanceof import_obsidian.TFolder;
      pane.createDiv({
        cls: "nyb-empty",
        text: found ? "\u4ECA\u3084\u308B\u3053\u3068\u306F\u3042\u308A\u307E\u305B\u3093\u3002" : `\u30AB\u30FC\u30C9\u306E\u30D5\u30A9\u30EB\u30C0\uFF08${folder}\uFF09\u304C\u307E\u3060\u3042\u308A\u307E\u305B\u3093\u3002\u30A8\u30FC\u30B8\u30A7\u30F3\u30C8\u304C\u6700\u521D\u306E\u30AB\u30FC\u30C9\u3092\u7F6E\u304F\u3068\u3001\u3053\u3053\u306B\u51FA\u307E\u3059\u3002`
      });
    }
    if (!done.length) return;
    const button = pane.createEl("button", { cls: "nyb-group nyb-done-toggle", attr: { "aria-expanded": String(this.showDone), "data-focus": "done" } });
    button.createSpan({ text: `\u5B8C\u4E86 ${done.length}` });
    (0, import_obsidian.setIcon)(button.createSpan(), this.showDone ? "chevron-down" : "chevron-right");
    button.addEventListener("click", () => {
      this.showDone = !this.showDone;
      void this.draw();
    });
    if (this.showDone) for (const card of done.slice(0, 30)) this.drawRow(pane, card, card === current);
  }
  drawRow(pane, card, isCurrent) {
    const isDone = card.status === DONE;
    const item = pane.createDiv({ cls: "nyb-item" });
    const row = item.createEl("button", { cls: "nyb-row", attr: { "data-focus": card.path } });
    row.toggleClass("is-done", isDone);
    row.toggleClass("is-current", isCurrent && this.wide);
    if (isCurrent && this.wide) row.setAttribute("aria-current", "true");
    row.createDiv({ cls: "nyb-title", text: card.title });
    const next = nextStep(card);
    if (next && !isDone) row.createDiv({ cls: "nyb-next", text: next });
    const foot = row.createDiv({ cls: "nyb-foot" });
    if (card.product) foot.createSpan({ text: card.product });
    if (card.status === "\u30EC\u30D3\u30E5\u30FC\u5F85\u3061") foot.createSpan({ text: card.status });
    if (!isDone) drawTicks(foot, card);
    const finish = item.createEl("button", {
      cls: "nyb-finish clickable-icon",
      attr: { "aria-label": isDone ? "\u3084\u308B\u3053\u3068\u306B\u623B\u3059" : "\u5B8C\u4E86\u306B\u3059\u308B", "data-focus": "finish" + card.path }
    });
    (0, import_obsidian.setIcon)(finish, isDone ? "rotate-ccw" : "check");
    finish.addEventListener("click", () => void (isDone ? this.plugin.setProp(card, "status", "\u9032\u884C\u4E2D") : this.plugin.finish(card)));
    row.addEventListener("click", () => this.select(card.path));
    row.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.cardMenu(card).showAtMouseEvent(e);
    });
  }
  // ---- 詳細 ----
  async drawDetail(pane, card, component) {
    const file = this.app.vault.getAbstractFileByPath(card.path);
    if (!(file instanceof import_obsidian.TFile)) return;
    const text = await this.app.vault.cachedRead(file);
    const isDone = card.status === DONE;
    const top = pane.createDiv({ cls: "nyb-top" });
    if (!this.wide) {
      const back = top.createEl("button", { cls: "nyb-back clickable-icon", attr: { "data-focus": "back" } });
      (0, import_obsidian.setIcon)(back.createSpan(), "chevron-left");
      back.createSpan({ text: "\u4E00\u89A7" });
      back.addEventListener("click", () => this.select(null));
    }
    const more = top.createEl("button", { cls: "nyb-more clickable-icon", attr: { "aria-label": "\u512A\u5148\u5EA6\u30FB\u72B6\u614B\u3092\u5909\u3048\u308B", "data-focus": "more" } });
    (0, import_obsidian.setIcon)(more, "more-horizontal");
    more.addEventListener("click", (e) => this.cardMenu(card).showAtMouseEvent(e));
    const article = pane.createDiv({ cls: "nyb-article" });
    article.createEl("h2", { cls: "nyb-heading", text: card.title });
    const foot = article.createDiv({ cls: "nyb-foot" });
    if (card.product) foot.createSpan({ text: card.product });
    foot.createSpan({ text: isDone ? DONE : PRIORITY_LABEL[card.priority] });
    if (card.status === "\u30EC\u30D3\u30E5\u30FC\u5F85\u3061") foot.createSpan({ text: card.status });
    drawTicks(foot, card);
    const content = article.createDiv({ cls: "nyb-body markdown-rendered" });
    for (const section of sections(text)) {
      let target = content;
      if (section.heading) {
        const details = content.createEl("details", { cls: "nyb-section" });
        details.open = !this.folded.has(section.heading);
        details.createEl("summary", { text: section.heading });
        details.addEventListener("toggle", () => {
          if (details.open) this.folded.delete(section.heading);
          else this.folded.add(section.heading);
          this.app.saveLocalStorage("needs-you-board-folded", [...this.folded]);
        });
        target = details.createDiv();
      }
      await import_obsidian.MarkdownRenderer.render(this.app, fenceLinks(section.text), target, card.path, component);
    }
    this.bindTasks(content, card, file);
    const bar = pane.createDiv({ cls: "nyb-bar" });
    const action = (label, focus, run, cta = false) => {
      const b = bar.createEl("button", { text: label, cls: cta ? "mod-cta" : "", attr: { "data-focus": focus } });
      b.addEventListener("click", run);
    };
    const message = doneMessage(text);
    if (isDone) {
      if (message) action("\u5831\u544A\u6587\u3092\u30B3\u30D4\u30FC", "main", () => copy(message), true);
      action("\u623B\u3059", "sub", () => void this.plugin.setProp(card, "status", "\u9032\u884C\u4E2D"));
    } else {
      action("\u8CEA\u554F\u3059\u308B", "sub", () => void this.plugin.ask(card));
      action("\u5B8C\u4E86\u306B\u3059\u308B", "main", () => {
        this.selected = card.path;
        void this.plugin.finish(card);
      }, card.tasks.length > 0 && card.tasks.every((t) => t.done));
    }
  }
  bindTasks(content, card, file) {
    const boxes = Array.from(content.querySelectorAll("input.task-list-item-checkbox"));
    boxes.forEach((box, i) => {
      const task = card.tasks[i];
      if (!task || boxes.length !== card.tasks.length) {
        box.disabled = true;
        return;
      }
      box.dataset.focus = `task${i}`;
      box.addEventListener("click", (e) => {
        e.stopPropagation();
        let stale = false;
        void this.app.vault.process(file, (data) => {
          const out = toggleTask(data, task);
          stale = out === null;
          return out ?? data;
        }).then(() => {
          if (!stale) return;
          new import_obsidian.Notice("\u30AB\u30FC\u30C9\u304C\u66F4\u65B0\u3055\u308C\u3066\u3044\u305F\u306E\u3067\u3001\u8AAD\u307F\u76F4\u3057\u307E\u3057\u305F\u3002\u3082\u3046\u4E00\u5EA6\u30C1\u30A7\u30C3\u30AF\u3057\u3066\u304F\u3060\u3055\u3044\u3002");
          void this.plugin.reload();
        });
      });
    });
  }
  cardMenu(card) {
    const menu = new import_obsidian.Menu();
    menu.addItem((i) => i.setTitle("\u30CE\u30FC\u30C8\u3092\u958B\u304F").setIcon("file-text").onClick(() => void this.plugin.openNote(card.path)));
    menu.addItem((i) => i.setTitle("\u5831\u544A\u6587\u3092\u30B3\u30D4\u30FC").setIcon("copy").onClick(async () => {
      const file = this.app.vault.getAbstractFileByPath(card.path);
      const message = file instanceof import_obsidian.TFile ? doneMessage(await this.app.vault.cachedRead(file)) : "";
      if (message) copy(message);
      else new import_obsidian.Notice("\u3053\u306E\u30AB\u30FC\u30C9\u306B\u306F\u5831\u544A\u6587\u304C\u3042\u308A\u307E\u305B\u3093\u3002");
    }));
    menu.addSeparator();
    for (const p of [1, 2, 3]) {
      menu.addItem((i) => i.setTitle(PRIORITY_LABEL[p] ?? "").setChecked(card.priority === p).onClick(() => void this.plugin.setProp(card, "priority", p)));
    }
    menu.addSeparator();
    for (const s of STATUSES) {
      menu.addItem((i) => i.setTitle(s).setChecked(card.status === s).onClick(() => void this.plugin.setProp(card, "status", s)));
    }
    return menu;
  }
};
function drawTicks(el, card) {
  if (!card.tasks.length) return;
  const done = card.tasks.filter((t) => t.done).length;
  const ticks = el.createSpan({ cls: "nyb-ticks", attr: { role: "img", "aria-label": `${card.tasks.length}\u500B\u306E\u3046\u3061${done}\u500B\u304C\u7D42\u308F\u308A` } });
  for (const t of card.tasks) ticks.createSpan({ cls: t.done ? "is-done" : "" });
}
function copy(text) {
  void navigator.clipboard.writeText(text).then(
    () => new import_obsidian.Notice("\u30B3\u30D4\u30FC\u3057\u307E\u3057\u305F\u3002\u5143\u306E\u4F1A\u8A71\u306B\u8CBC\u3063\u3066\u304F\u3060\u3055\u3044\u3002"),
    () => new import_obsidian.Notice("\u30B3\u30D4\u30FC\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002")
  );
}
var BoardSettings = class extends import_obsidian.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl, plugin } = this;
    containerEl.empty();
    const save = (0, import_obsidian.debounce)(() => void plugin.saveSettings(), 500, true);
    new import_obsidian.Setting(containerEl).setName("\u30AB\u30FC\u30C9\u306E\u30D5\u30A9\u30EB\u30C0").setDesc("\u30A8\u30FC\u30B8\u30A7\u30F3\u30C8\u304C\u30AB\u30FC\u30C9\u3092\u7F6E\u304F\u5834\u6240\u3002Vault \u306E\u4E2D\u306E\u30D1\u30B9\u3067\u66F8\u304F\u3002").addText((t) => t.setPlaceholder(DEFAULTS.folder).setValue(plugin.settings.folder).onChange((v) => {
      plugin.settings.folder = v.trim() ? (0, import_obsidian.normalizePath)(v.trim()) : DEFAULTS.folder;
      save();
    }));
    new import_obsidian.Setting(containerEl).setName("\u30D5\u30A1\u30A4\u30EB\u4E00\u89A7\u3067\u30D5\u30A9\u30EB\u30C0\u3092\u96A0\u3059").setDesc("\u30AB\u30FC\u30C9\u306E\u30D5\u30A9\u30EB\u30C0\u3092\u5DE6\u306E\u30D5\u30A1\u30A4\u30EB\u4E00\u89A7\u306B\u51FA\u3055\u306A\u3044\u3002\u30D5\u30A1\u30A4\u30EB\u306F\u6D88\u3048\u306A\u3044\u3002").addToggle((t) => t.setValue(plugin.settings.hideFolder).onChange((v) => {
      plugin.settings.hideFolder = v;
      save();
    }));
  }
};
