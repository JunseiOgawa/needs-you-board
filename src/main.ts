import {
	App, Component, ItemView, MarkdownRenderer, Menu, Notice, Plugin, PluginSettingTab, Setting,
	TFile, TFolder, WorkspaceLeaf, debounce, normalizePath, setIcon,
} from "obsidian";
import {
	Card, DONE, PRIORITY_LABEL, STATUSES, body, doneMessage, nextStep, sortDone, sortOpen, toCard, toggleTask,
} from "./cards";

const VIEW = "needs-you-board";
const TITLE = "自分の番";
const ASK_COMMAND = "agent-client:open-new-chat-view";

type Place = "left" | "right" | "bottom";
const PLACES: { id: Place; icon: string; label: string }[] = [
	{ id: "left", icon: "panel-left", label: "左のサイドバーに出す" },
	{ id: "right", icon: "panel-right", label: "右のサイドバーに出す" },
	{ id: "bottom", icon: "panel-bottom", label: "下に出す" },
];

interface Settings {
	folder: string;
	hideFolder: boolean;
}
const DEFAULTS: Settings = { folder: "ボード/カード", hideFolder: true };

export default class NeedsYouPlugin extends Plugin {
	settings: Settings = DEFAULTS;
	cards: Card[] = [];
	private statusBar: HTMLElement | null = null;
	private hideSheet: CSSStyleSheet | null = null;
	private loadId = 0;

	async onload() {
		this.settings = Object.assign({}, DEFAULTS, await this.loadData());
		this.registerView(VIEW, (leaf) => new BoardView(leaf, this));
		this.addSettingTab(new BoardSettings(this.app, this));
		this.addRibbonIcon("list-checks", TITLE, () => this.toggle());

		this.addCommand({ id: "toggle", name: `${TITLE}を開く・閉じる`, callback: () => this.toggle() });
		for (const p of PLACES) this.addCommand({ id: "open-" + p.id, name: `${TITLE}を${p.label}`, callback: () => this.openAt(p.id) });

		this.statusBar = this.addStatusBarItem();
		this.statusBar.addClass("mod-clickable", "nyb-status");
		this.statusBar.setAttribute("aria-label", TITLE);
		this.statusBar.setAttribute("data-tooltip-position", "top");
		this.registerDomEvent(this.statusBar, "click", () => this.toggle());

		this.app.workspace.onLayoutReady(() => {
			const changed = (path: string) => { if (this.inFolder(path)) this.reloadSoon(); };
			this.registerEvent(this.app.metadataCache.on("changed", (f) => changed(f.path)));
			const moved = (...paths: string[]) => { paths.forEach(changed); this.hideSoon(); };
			this.registerEvent(this.app.vault.on("create", (f) => moved(f.path)));
			this.registerEvent(this.app.vault.on("delete", (f) => moved(f.path)));
			this.registerEvent(this.app.vault.on("rename", (f, old) => moved(f.path, old)));
			this.applyHide();
			void this.reload();
			// このPCで初めて動いたときだけ、右に出しておく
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

	private inFolder(path: string): boolean {
		return path === this.settings.folder || path.startsWith(this.settings.folder + "/");
	}

	private reloadSoon = debounce(() => void this.reload(), 150, true);

	async reload() {
		const id = ++this.loadId;
		const folder = this.app.vault.getAbstractFileByPath(this.settings.folder);
		const files = folder instanceof TFolder
			? folder.children.filter((f): f is TFile => f instanceof TFile && f.extension === "md") : [];
		const cards = await Promise.all(files.map(async (f) =>
			toCard(f.path, f.stat.mtime, this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}, await this.app.vault.cachedRead(f))));
		if (id !== this.loadId) return;
		this.cards = cards;
		this.drawStatusBar();
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
			if (leaf.view instanceof BoardView) await leaf.view.draw();
		}
	}

	private drawStatusBar() {
		if (!this.statusBar) return;
		const open = sortOpen(this.cards);
		this.statusBar.empty();
		setIcon(this.statusBar.createSpan({ cls: "nyb-status-icon" }), "list-checks");
		this.statusBar.createSpan({ text: `${TITLE} ${open.length}` });
		this.statusBar.toggleClass("nyb-urgent", open.some((c) => c.priority === 1));
	}

	// ---- 場所 ----

	private place(): Place {
		const saved: unknown = this.app.loadLocalStorage("needs-you-board-place");
		return saved === "left" || saved === "bottom" ? saved : "right";
	}

	async openAt(place: Place) {
		const ws = this.app.workspace;
		let leaf: WorkspaceLeaf | null;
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
	private noteLeaf(path?: string): WorkspaceLeaf | null {
		const ws = this.app.workspace;
		const all: WorkspaceLeaf[] = [];
		ws.iterateRootLeaves((l) => { if (l.view.getViewType() !== VIEW) all.push(l); });
		const same = path ? all.find((l) => (l.getViewState().state as { file?: string } | undefined)?.file === path) : undefined;
		if (same) return same;
		const recent = ws.getMostRecentLeaf();
		return (recent && all.includes(recent) ? recent : all[0]) ?? null;
	}

	async openNote(path: string): Promise<boolean> {
		const ws = this.app.workspace;
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return false;
		let leaf = this.noteLeaf(path);
		if (leaf) {
			const state = leaf.getViewState();
			const same = (state.state as { file?: string } | undefined)?.file === path;
			const reusable = !state.pinned && (state.type === "markdown" || state.type === "empty");
			if (!same && !reusable) leaf = ws.createLeafInParent(leaf.parent as Parameters<typeof ws.createLeafInParent>[0], -1);
		} else {
			leaf = ws.getLeaf("split", "vertical");
		}
		await leaf.openFile(file, { active: true });
		return true;
	}

	/** カードを開いてから Agent Client の新しいチャットを出す。開いているノートはチャットに自動で渡る */
	async ask(card: Card) {
		if (!(await this.openNote(card.path))) return;
		const commands = (this.app as App & { commands?: { executeCommandById(id: string): boolean } }).commands;
		if (!commands?.executeCommandById(ASK_COMMAND)) {
			new Notice("Agent Client が見つかりません。カードを開いたので、いつものエージェントで質問してください。");
		}
	}

	async setProp(card: Card, key: "priority" | "status", value: string | number) {
		const file = this.app.vault.getAbstractFileByPath(card.path);
		if (!(file instanceof TFile)) return;
		await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => { fm[key] = value; });
	}

	// ---- ファイル一覧でカードのフォルダを隠す ----

	private hideSoon = debounce(() => this.applyHide(), 150, true);

	private clearHide() {
		if (!this.hideSheet) return;
		const sheet = this.hideSheet;
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
		this.hideSheet = null;
	}

	applyHide() {
		this.clearHide();
		if (!this.settings.hideFolder || !this.settings.folder) return;
		// 上のフォルダにカード以外のものがなければ、そのフォルダごと隠す。ほかのノートは隠さない
		let target = this.app.vault.getAbstractFileByPath(this.settings.folder);
		while (target?.parent && !target.parent.isRoot() && target.parent.children.length === 1) target = target.parent;
		if (!(target instanceof TFolder)) return;
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(`.nav-folder:has(> .nav-folder-title[data-path="${CSS.escape(target.path)}"]) { display: none; }`);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		this.hideSheet = sheet;
	}
}

/** 下に出したとき、高さを3分の1ほどにする。公開されていない機能なので、なければ何もしない */
function shrink(leaf: WorkspaceLeaf) {
	const tabs = leaf.parent as unknown as { parent?: { children?: { setDimension?: (n: number) => void }[] } };
	const items = tabs.parent?.children;
	if (items?.length !== 2) return;
	items[0]?.setDimension?.(65);
	items[1]?.setDimension?.(35);
}

class BoardView extends ItemView {
	navigation = false;
	// open や close は Obsidian の画面が内部で使う名前なので、ここの変数名にしない
	private expanded = new Set<string>();
	private showDone = false;
	private rendered: Component | null = null;
	private drawId = 0;

	constructor(leaf: WorkspaceLeaf, private plugin: NeedsYouPlugin) {
		super(leaf);
		this.icon = "list-checks";
	}

	getViewType() { return VIEW; }
	getDisplayText() { return TITLE; }

	async onOpen() {
		this.contentEl.addClass("nyb");
		this.registerDomEvent(this.contentEl, "click", (e) => {
			const a = (e.target as HTMLElement).closest("a.internal-link");
			if (!a) return;
			e.preventDefault();
			const path = a.closest<HTMLElement>("[data-path]")?.dataset.path ?? "";
			void this.app.workspace.openLinkText(a.getAttribute("data-href") ?? "", path, "tab");
		});
		await this.draw();
	}

	async onClose() {
		this.drawId++;
		this.rendered?.unload();
		this.rendered = null;
	}

	async draw() {
		const id = ++this.drawId;
		const open = sortOpen(this.plugin.cards);
		const done = sortDone(this.plugin.cards);
		const component = new Component();
		component.load();

		// 先に画面の外で組み立てて、差し替えるときのちらつきを防ぐ
		const root = createDiv({ cls: "nyb-root" });
		this.drawHeader(root, open.length);
		const list = root.createDiv({ cls: "nyb-list" });
		for (const card of open) await this.drawCard(list, card, component);
		if (!open.length) this.drawEmpty(list);
		if (done.length) await this.drawDone(root, done, component);

		if (id !== this.drawId) {
			component.unload();
			return;
		}
		const scroll = this.contentEl.scrollTop;
		const focus = this.contentEl.contains(document.activeElement)
			? (document.activeElement as HTMLElement).dataset.focus : undefined;
		this.rendered?.unload();
		this.rendered = component;
		this.contentEl.empty();
		this.contentEl.append(root);
		this.contentEl.scrollTop = scroll;
		if (focus) this.contentEl.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
	}

	private drawHeader(root: HTMLElement, count: number) {
		const head = root.createDiv({ cls: "nyb-head" });
		head.createSpan({ cls: "nyb-head-title", text: TITLE });
		head.createSpan({ cls: "nyb-count", text: String(count) });
		const tools = head.createDiv({ cls: "nyb-tools" });
		for (const p of PLACES) {
			const b = tools.createEl("button", { cls: "clickable-icon", attr: { "aria-label": p.label } });
			setIcon(b, p.icon);
			b.addEventListener("click", () => void this.plugin.openAt(p.id));
		}
	}

	private drawEmpty(list: HTMLElement) {
		const { folder } = this.plugin.settings;
		const found = this.app.vault.getAbstractFileByPath(folder) instanceof TFolder;
		list.createDiv({
			cls: "nyb-empty",
			text: found ? "今やることはありません。" : `カードのフォルダ（${folder}）がまだありません。エージェントが最初のカードを置くと、ここに出ます。`,
		});
	}

	private async drawDone(root: HTMLElement, done: Card[], component: Component) {
		const button = root.createEl("button", { cls: "nyb-done-toggle", attr: { "aria-expanded": String(this.showDone), "data-focus": "done" } });
		setIcon(button.createSpan(), this.showDone ? "chevron-down" : "chevron-right");
		button.createSpan({ text: `完了 ${done.length}` });
		button.addEventListener("click", () => { this.showDone = !this.showDone; void this.draw(); });
		if (!this.showDone) return;
		const list = root.createDiv({ cls: "nyb-list nyb-list-done" });
		for (const card of done.slice(0, 30)) await this.drawCard(list, card, component);
	}

	private async drawCard(list: HTMLElement, card: Card, component: Component) {
		const isOpen = this.expanded.has(card.path);
		const el = list.createDiv({ cls: `nyb-card nyb-p${card.priority}`, attr: { "data-path": card.path } });
		el.toggleClass("is-open", isOpen);

		const row = el.createEl("button", { cls: "nyb-row", attr: { "aria-expanded": String(isOpen), "data-focus": card.path } });
		const meta = row.createDiv({ cls: "nyb-meta" });
		if (card.product) meta.createSpan({ cls: "nyb-product", text: card.product });
		if (card.status !== DONE) meta.createSpan({ cls: "nyb-priority", text: PRIORITY_LABEL[card.priority] });
		if (card.status !== "未着手" && card.status !== DONE) meta.createSpan({ text: card.status });
		const finished = card.tasks.filter((t) => t.done).length;
		if (card.tasks.length) meta.createSpan({ cls: "nyb-progress", text: `${finished}/${card.tasks.length}` });
		row.createDiv({ cls: "nyb-title", text: card.title });
		const next = nextStep(card);
		if (next && !isOpen && card.status !== DONE) row.createDiv({ cls: "nyb-next", text: next });
		row.addEventListener("click", () => {
			if (isOpen) this.expanded.delete(card.path); else this.expanded.add(card.path);
			void this.draw();
		});
		row.addEventListener("contextmenu", (e) => { e.preventDefault(); this.menu(card).showAtMouseEvent(e); });
		if (!isOpen) return;
		try {
			await this.drawBody(el, card, component);
		} catch (e) {
			console.error("needs-you-board", e);
			el.createDiv({ cls: "nyb-empty", text: "このカードを表示できませんでした。「ノートで開く」で確認してください。" });
		}
	}

	private async drawBody(el: HTMLElement, card: Card, component: Component) {
		const file = this.app.vault.getAbstractFileByPath(card.path);
		if (!(file instanceof TFile)) return;
		const text = await this.app.vault.cachedRead(file);

		const bar = el.createDiv({ cls: "nyb-actions" });
		const action = (icon: string, label: string, run: () => void, cta = false) => {
			const b = bar.createEl("button", { cls: cta ? "mod-cta" : "", attr: { "data-focus": card.path + label } });
			setIcon(b.createSpan(), icon);
			b.createSpan({ text: label });
			b.addEventListener("click", run);
			return b;
		};
		action("message-circle", "質問する", () => void this.plugin.ask(card));
		const allDone = card.tasks.length > 0 && card.tasks.every((t) => t.done);
		if (card.status === DONE) action("rotate-ccw", "戻す", () => void this.plugin.setProp(card, "status", "進行中"));
		else action("check", "完了にする", () => void this.plugin.setProp(card, "status", DONE), allDone);
		const message = doneMessage(text);
		if (message) {
			action("copy", "報告文をコピー", () => {
				void navigator.clipboard.writeText(message).then(
					() => new Notice("コピーしました。元の会話に貼ってください。"),
					() => new Notice("コピーできませんでした。"));
			});
		}
		const more = bar.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "その他", "data-focus": card.path + "more" } });
		setIcon(more, "more-horizontal");
		more.addEventListener("click", (e) => this.menu(card).showAtMouseEvent(e));

		const content = el.createDiv({ cls: "nyb-body markdown-rendered" });
		await MarkdownRenderer.render(this.app, body(text), content, card.path, component);
		const boxes = Array.from(content.querySelectorAll<HTMLInputElement>("input.task-list-item-checkbox"));
		boxes.forEach((box, i) => {
			const task = card.tasks[i];
			// 数が合わないときは、違う行を書き換えないように操作を止める
			if (!task || boxes.length !== card.tasks.length) {
				box.disabled = true;
				return;
			}
			box.dataset.focus = `${card.path}#${i}`;
			box.addEventListener("click", (e) => {
				e.stopPropagation();
				let stale = false;
				void this.app.vault.process(file, (data) => {
					const out = toggleTask(data, task);
					stale = out === null;
					return out ?? data;
				}).then(() => {
					if (!stale) return;
					new Notice("カードが更新されていたので、読み直しました。もう一度チェックしてください。");
					void this.plugin.reload();
				});
			});
		});
	}

	private menu(card: Card): Menu {
		const menu = new Menu();
		menu.addItem((i) => i.setTitle("ノートで開く").setIcon("file-text").onClick(() => void this.plugin.openNote(card.path)));
		menu.addSeparator();
		for (const p of [1, 2, 3] as const) {
			menu.addItem((i) => i.setTitle(`優先度: ${PRIORITY_LABEL[p]}`).setChecked(card.priority === p)
				.onClick(() => void this.plugin.setProp(card, "priority", p)));
		}
		menu.addSeparator();
		for (const s of STATUSES) {
			menu.addItem((i) => i.setTitle(s).setChecked(card.status === s).onClick(() => void this.plugin.setProp(card, "status", s)));
		}
		return menu;
	}
}

class BoardSettings extends PluginSettingTab {
	constructor(app: App, private plugin: NeedsYouPlugin) {
		super(app, plugin);
	}

	display() {
		const { containerEl, plugin } = this;
		containerEl.empty();
		const save = debounce(() => void plugin.saveSettings(), 500, true);
		new Setting(containerEl)
			.setName("カードのフォルダ")
			.setDesc("エージェントがカードを置く場所。Vault の中のパスで書く。")
			.addText((t) => t.setPlaceholder(DEFAULTS.folder).setValue(plugin.settings.folder).onChange((v) => {
				plugin.settings.folder = v.trim() ? normalizePath(v.trim()) : DEFAULTS.folder;
				save();
			}));
		new Setting(containerEl)
			.setName("ファイル一覧でフォルダを隠す")
			.setDesc("カードのフォルダを左のファイル一覧に出さない。ファイルは消えない。")
			.addToggle((t) => t.setValue(plugin.settings.hideFolder).onChange((v) => {
				plugin.settings.hideFolder = v;
				save();
			}));
	}
}
