// カードの読み取り。Obsidian に依存しない処理だけを置く。

export const DONE = "完了";
export const STATUSES = ["未着手", "進行中", "レビュー待ち", DONE];
export const PRIORITY_LABEL: Record<number, string> = { 1: "今すぐ", 2: "今週中", 3: "時間があるとき" };

export interface Task {
	line: number;
	text: string;
	raw: string;
	done: boolean;
}

export interface Card {
	path: string;
	title: string;
	product: string;
	priority: 1 | 2 | 3;
	status: string;
	next: string;
	created: string;
	mtime: number;
	tasks: Task[];
}

const TASK = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)(.)(\]\s+)(.*)$/;
const FENCE = /^\s*(?:>\s*)*(`{3,}|~{3,})/;

/** コードの囲みとプロパティを除いた、チェック項目の一覧 */
export function findTasks(text: string): Task[] {
	const tasks: Task[] = [];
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

/** 読んだ時から行が変わっていたら null を返し、別の項目を書き換えない */
export function toggleTask(text: string, task: Task): string | null {
	const lines = text.split("\n");
	const line = lines[task.line];
	if (line === undefined || line.replace(/\r$/, "") !== task.raw) return null;
	lines[task.line] = line.replace(TASK, (_all, a: string, _mark: string, b: string, rest: string) =>
		a + (task.done ? " " : "x") + b + rest);
	return lines.join("\n");
}

const str = (v: unknown): string =>
	typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : v instanceof Date ? v.toISOString().slice(0, 10) : "";

export function toCard(path: string, mtime: number, props: Record<string, unknown>, text: string): Card {
	const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
	const product = str(props.product);
	const p = Number(props.priority);
	return {
		path,
		product,
		title: product && name.startsWith(product + " ") ? name.slice(product.length + 1) : name,
		priority: p === 1 || p === 2 ? p : 3,
		status: str(props.status) || "未着手",
		next: str(props.next),
		created: str(props.created),
		mtime,
		tasks: findTasks(text),
	};
}

export function sortOpen(cards: Card[]): Card[] {
	return cards
		.filter((c) => c.status !== DONE)
		.sort((a, b) => a.priority - b.priority || a.created.localeCompare(b.created) || a.path.localeCompare(b.path));
}

export function sortDone(cards: Card[]): Card[] {
	return cards.filter((c) => c.status === DONE).sort((a, b) => b.mtime - a.mtime);
}

/** 一覧に出す「次にやること」。手を付けたあとは、最初の未完了の項目を出す */
export function nextStep(card: Card): string {
	const plain = (s: string) => s.replace(/!?\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*`]/g, "");
	const started = card.tasks.some((t) => t.done);
	const first = card.tasks.find((t) => !t.done);
	if (started) return first ? plain(first.text) : "全部チェック済み";
	return card.next || (first ? plain(first.text) : "");
}

/** プロパティと最初の大見出しを除いた本文 */
export function body(text: string): string {
	return text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").replace(/^\s*# .*(\r?\n|$)/, "");
}

/** 「終わったら」にある、元の会話へ貼る文 */
export function doneMessage(text: string): string {
	const part = /^## 終わったら[ \t]*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(text)?.[1] ?? "";
	return part
		.split(/\r?\n/)
		.filter((l) => /^\s*>/.test(l))
		.map((l) => l.replace(/^\s*>\s?/, ""))
		.join("\n")
		.trim();
}

export interface Section {
	heading: string;
	text: string;
}

/** 本文を「## 見出し」ごとに分ける。コードの中の ## では分けない */
export function sections(text: string): Section[] {
	const out: Section[] = [{ heading: "", text: "" }];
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

/** URL のすぐ後ろに続く日本語の括弧や句読点が、リンクに巻き込まれないようにする。コードの中は変えない */
export function fenceLinks(text: string): string {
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
		return line.split(/(`+[^`]*`+)/).map((part, i) => i % 2 ? part
			: part.replace(/(^|[^<(["'=])(https?:\/\/[^\s<>"'`)\]、。，．「」『』（）【】［］〈〉《》｛｝！？：；]+)(?=[、。，．「」『』（）【】［］〈〉《》｛｝！？：；])/g, "$1<$2>")).join("");
	}).join("\n");
}
