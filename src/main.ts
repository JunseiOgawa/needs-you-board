import {
	App, Component, ItemView, MarkdownRenderer, Menu, Notice, Plugin, PluginSettingTab, Setting,
	TFile, TFolder, WorkspaceLeaf, debounce, normalizePath, setIcon,
} from "obsidian";
import {
	Card, DONE, PRIORITY_LABEL, STATUSES, doneMessage, fenceLinks, nextStep, sections, sortDone, sortOpen, toCard, toggleTask,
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
	}

	// ---- 場所 ----

	private place(): Place {
		const saved: unknown = this.app.loadLocalStorage("needs-you-board-place");
		return saved === "left" || saved === "bottom" ? saved : "right";
	}

	placeMenu(): Menu {
		const menu = new Menu();
		for (const p of PLACES) {
			menu.addItem((i) => i.setTitle(p.label).setIcon(p.icon).setChecked(this.place() === p.id).onClick(() => void this.openAt(p.id)));
		}
		return menu;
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

	/** 完了にして、押し間違いを戻せる通知を出す */
	async finish(card: Card) {
		const file = this.app.vault.getAbstractFileByPath(card.path);
		if (!(file instanceof TFile)) return;
		const message = doneMessage(await this.app.vault.cachedRead(file));
		await this.setProp(card, "status", DONE);
		const notice = new Notice(createFragment((f) => {
			f.createDiv({ text: `「${card.title}」を完了にしました。` });
			const row = f.createDiv({ cls: "nyb-notice" });
			row.createEl("button", { text: "元に戻す" }).addEventListener("click", () => {
				notice.hide();
				void this.setProp(card, "status", card.status);
			});
			if (message) row.createEl("button", { text: "報告文をコピー" }).addEventListener("click", () => copy(message));
		}), 8000);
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

/** 一覧と詳細を横に並べる幅 */
const WIDE = 640;
/** 最初は閉じておく見出し。手順を先に読めるようにする */
const FOLDED = ["背景", "終わったら", "質問メモ"];

class BoardView extends ItemView {
	navigation = false;
	// open や close は Obsidian の画面が内部で使う名前なので、ここの変数名にしない
	private selected: string | null = null;
	private showDone = false;
	private folded = new Set(FOLDED);
	private scrolls = new Map<string, number>();
	private wide = false;
	private nextFocus: string | null = null;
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
		const saved: unknown = this.app.loadLocalStorage("needs-you-board-folded");
		if (Array.isArray(saved)) this.folded = new Set(saved.filter((v): v is string => typeof v === "string"));
		this.registerDomEvent(this.contentEl, "click", (e) => {
			const a = (e.target as HTMLElement).closest("a.internal-link");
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

	private select(path: string | null) {
		this.nextFocus = path ? "detail" : this.selected;
		if (path) this.scrolls.delete("detail");
		this.selected = path;
		void this.draw();
	}

	async draw() {
		const id = ++this.drawId;
		const component = new Component();
		component.load();
		this.wide = this.contentEl.clientWidth >= WIDE;
		const open = sortOpen(this.plugin.cards);
		const done = sortDone(this.plugin.cards);
		const picked = this.plugin.cards.find((c) => c.path === this.selected);
		if (!picked) this.selected = null;
		const current = picked ?? (this.wide ? open[0] : undefined);

		// 先に画面の外で組み立てて、差し替えるときのちらつきを防ぐ
		const root = createDiv({ cls: "nyb-root" });
		root.toggleClass("is-wide", this.wide);
		if (this.wide || !current) this.drawList(root, open, done, current);
		if (current) {
			const pane = root.createDiv({ cls: "nyb-detail", attr: { "data-scroll": "detail", "data-focus": "detail", tabindex: "-1" } });
			try {
				await this.drawDetail(pane, current, component);
			} catch (e) {
				console.error("needs-you-board", e);
				pane.createDiv({ cls: "nyb-empty", text: "このカードを表示できませんでした。ノートを開いて中身を確認してください。" });
			}
		}
		if (id !== this.drawId) {
			component.unload();
			return;
		}

		this.contentEl.querySelectorAll<HTMLElement>("[data-scroll]").forEach((el) => this.scrolls.set(el.dataset.scroll ?? "", el.scrollTop));
		if (this.nextFocus === "detail") this.scrolls.delete("detail");
		const active = this.contentEl.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.focus : undefined;
		const focus = this.nextFocus ?? active;
		this.nextFocus = null;
		this.rendered?.unload();
		this.rendered = component;
		this.contentEl.empty();
		this.contentEl.append(root);
		root.querySelectorAll<HTMLElement>("[data-scroll]").forEach((el) => { el.scrollTop = this.scrolls.get(el.dataset.scroll ?? "") ?? 0; });
		if (focus) root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
	}

	// ---- 一覧 ----

	private drawList(root: HTMLElement, open: Card[], done: Card[], current?: Card) {
		const pane = root.createDiv({ cls: "nyb-list", attr: { "data-scroll": "list" } });
		const place = pane.createEl("button", { cls: "nyb-place clickable-icon", attr: { "aria-label": "置き場所を変える", "data-focus": "place" } });
		setIcon(place, "panel-right");
		place.addEventListener("click", (e) => this.plugin.placeMenu().showAtMouseEvent(e));

		for (const p of [1, 2, 3] as const) {
			const group = open.filter((c) => c.priority === p);
			if (!group.length) continue;
			pane.createEl("h3", { cls: "nyb-group", text: PRIORITY_LABEL[p] });
			for (const card of group) this.drawRow(pane, card, card === current);
		}
		if (!open.length) {
			const { folder } = this.plugin.settings;
			const found = this.app.vault.getAbstractFileByPath(folder) instanceof TFolder;
			pane.createDiv({
				cls: "nyb-empty",
				text: found ? "今やることはありません。" : `カードのフォルダ（${folder}）がまだありません。エージェントが最初のカードを置くと、ここに出ます。`,
			});
		}
		if (!done.length) return;
		const button = pane.createEl("button", { cls: "nyb-group nyb-done-toggle", attr: { "aria-expanded": String(this.showDone), "data-focus": "done" } });
		button.createSpan({ text: `完了 ${done.length}` });
		setIcon(button.createSpan(), this.showDone ? "chevron-down" : "chevron-right");
		button.addEventListener("click", () => { this.showDone = !this.showDone; void this.draw(); });
		if (this.showDone) for (const card of done.slice(0, 30)) this.drawRow(pane, card, card === current);
	}

	private drawRow(pane: HTMLElement, card: Card, isCurrent: boolean) {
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
		if (card.status === "レビュー待ち") foot.createSpan({ text: card.status });
		if (!isDone) drawTicks(foot, card);
		const finish = item.createEl("button", {
			cls: "nyb-finish clickable-icon",
			attr: { "aria-label": isDone ? "やることに戻す" : "完了にする", "data-focus": "finish" + card.path },
		});
		setIcon(finish, isDone ? "rotate-ccw" : "check");
		finish.addEventListener("click", () => void (isDone ? this.plugin.setProp(card, "status", "進行中") : this.plugin.finish(card)));
		row.addEventListener("click", () => this.select(card.path));
		row.addEventListener("contextmenu", (e) => { e.preventDefault(); this.cardMenu(card).showAtMouseEvent(e); });
	}

	// ---- 詳細 ----

	private async drawDetail(pane: HTMLElement, card: Card, component: Component) {
		const file = this.app.vault.getAbstractFileByPath(card.path);
		if (!(file instanceof TFile)) return;
		const text = await this.app.vault.cachedRead(file);
		const isDone = card.status === DONE;

		const top = pane.createDiv({ cls: "nyb-top" });
		if (!this.wide) {
			const back = top.createEl("button", { cls: "nyb-back clickable-icon", attr: { "data-focus": "back" } });
			setIcon(back.createSpan(), "chevron-left");
			back.createSpan({ text: "一覧" });
			back.addEventListener("click", () => this.select(null));
		}
		const more = top.createEl("button", { cls: "nyb-more clickable-icon", attr: { "aria-label": "優先度・状態を変える", "data-focus": "more" } });
		setIcon(more, "more-horizontal");
		more.addEventListener("click", (e) => this.cardMenu(card).showAtMouseEvent(e));

		const article = pane.createDiv({ cls: "nyb-article" });
		article.createEl("h2", { cls: "nyb-heading", text: card.title });
		const foot = article.createDiv({ cls: "nyb-foot" });
		if (card.product) foot.createSpan({ text: card.product });
		foot.createSpan({ text: isDone ? DONE : PRIORITY_LABEL[card.priority] });
		if (card.status === "レビュー待ち") foot.createSpan({ text: card.status });
		drawTicks(foot, card);

		const content = article.createDiv({ cls: "nyb-body markdown-rendered" });
		for (const section of sections(text)) {
			let target: HTMLElement = content;
			if (section.heading) {
				const details = content.createEl("details", { cls: "nyb-section" });
				details.open = !this.folded.has(section.heading);
				details.createEl("summary", { text: section.heading });
				details.addEventListener("toggle", () => {
					if (details.open) this.folded.delete(section.heading); else this.folded.add(section.heading);
					this.app.saveLocalStorage("needs-you-board-folded", [...this.folded]);
				});
				target = details.createDiv();
			}
			await MarkdownRenderer.render(this.app, fenceLinks(section.text), target, card.path, component);
		}
		this.bindTasks(content, card, file);

		const bar = pane.createDiv({ cls: "nyb-bar" });
		const action = (label: string, focus: string, run: () => void, cta = false) => {
			const b = bar.createEl("button", { text: label, cls: cta ? "mod-cta" : "", attr: { "data-focus": focus } });
			b.addEventListener("click", run);
		};
		const message = doneMessage(text);
		if (isDone) {
			if (message) action("報告文をコピー", "main", () => copy(message), true);
			action("戻す", "sub", () => void this.plugin.setProp(card, "status", "進行中"));
		} else {
			action("質問する", "sub", () => void this.plugin.ask(card));
			action("完了にする", "main", () => {
				this.selected = card.path;
				void this.plugin.finish(card);
			}, card.tasks.length > 0 && card.tasks.every((t) => t.done));
		}
	}

	private bindTasks(content: HTMLElement, card: Card, file: TFile) {
		const boxes = Array.from(content.querySelectorAll<HTMLInputElement>("input.task-list-item-checkbox"));
		boxes.forEach((box, i) => {
			const task = card.tasks[i];
			// 数が合わないときは、違う行を書き換えないように操作を止める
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
					new Notice("カードが更新されていたので、読み直しました。もう一度チェックしてください。");
					void this.plugin.reload();
				});
			});
		});
	}

	private cardMenu(card: Card): Menu {
		const menu = new Menu();
		menu.addItem((i) => i.setTitle("ノートを開く").setIcon("file-text").onClick(() => void this.plugin.openNote(card.path)));
		menu.addItem((i) => i.setTitle("報告文をコピー").setIcon("copy").onClick(async () => {
			const file = this.app.vault.getAbstractFileByPath(card.path);
			const message = file instanceof TFile ? doneMessage(await this.app.vault.cachedRead(file)) : "";
			if (message) copy(message); else new Notice("このカードには報告文がありません。");
		}));
		menu.addSeparator();
		for (const p of [1, 2, 3] as const) {
			menu.addItem((i) => i.setTitle(PRIORITY_LABEL[p] ?? "").setChecked(card.priority === p)
				.onClick(() => void this.plugin.setProp(card, "priority", p)));
		}
		menu.addSeparator();
		for (const s of STATUSES) {
			menu.addItem((i) => i.setTitle(s).setChecked(card.status === s).onClick(() => void this.plugin.setProp(card, "status", s)));
		}
		return menu;
	}
}

/** 手順1つにつき1本の刻み。終わった分に色が付く */
function drawTicks(el: HTMLElement, card: Card) {
	if (!card.tasks.length) return;
	const done = card.tasks.filter((t) => t.done).length;
	const ticks = el.createSpan({ cls: "nyb-ticks", attr: { role: "img", "aria-label": `${card.tasks.length}個のうち${done}個が終わり` } });
	for (const t of card.tasks) ticks.createSpan({ cls: t.done ? "is-done" : "" });
}

function copy(text: string) {
	void navigator.clipboard.writeText(text).then(
		() => new Notice("コピーしました。元の会話に貼ってください。"),
		() => new Notice("コピーできませんでした。"));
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
