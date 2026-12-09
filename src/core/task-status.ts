import type { StatusType, TaskStatusDefinition } from "./types";

/** Statuses map to the single character inside a Markdown checkbox. */
export const DEFAULT_STATUSES: TaskStatusDefinition[] = [
	{ id: "open", name: "Open", char: " ", color: "#7a7a7a", type: "open" },
	{ id: "in-progress", name: "In progress", char: "/", color: "#3b82c4", type: "open" },
	{ id: "done", name: "Done", char: "x", color: "#397a56", type: "done" },
	{ id: "cancelled", name: "Cancelled", char: "-", color: "#bf4545", type: "cancelled" },
];

const TYPES: readonly StatusType[] = ["open", "done", "cancelled"];

export function isStatusChar(value: unknown): value is string {
	return typeof value === "string" && [...value].length === 1 && value !== "]" && value !== "[";
}

/**
 * Validate saved statuses. A blank checkbox (open) and `x` (done) always exist,
 * because completing a task and creating one both rely on them.
 */
export function normalizeStatuses(saved: unknown): TaskStatusDefinition[] {
	const list = Array.isArray(saved) ? saved : DEFAULT_STATUSES;
	const chars = new Set<string>();
	const ids = new Set<string>();
	const out: TaskStatusDefinition[] = [];
	for (const item of list as Partial<TaskStatusDefinition>[]) {
		if (!item || typeof item !== "object") continue;
		const char = typeof item.char === "string" && item.char.toLowerCase() === "x" ? "x" : item.char;
		if (!isStatusChar(char) && char !== " ") continue;
		if (chars.has(char)) continue;
		const name = typeof item.name === "string" ? item.name.trim() : "";
		if (!name) continue;
		const type = TYPES.includes(item.type as StatusType) ? (item.type as StatusType) : "open";
		if (char === " " && type !== "open") continue;
		if (char === "x" && type !== "done") continue;
		const color =
			typeof item.color === "string" && /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : "#7a7a7a";
		let id = typeof item.id === "string" && /^[a-zA-Z0-9_-]+$/.test(item.id) ? item.id : "";
		if (!id || ids.has(id)) id = "status-" + (out.length + 1);
		while (ids.has(id)) id += "-x";
		ids.add(id);
		chars.add(char);
		out.push({ id, name, char: char, color, type });
	}
	for (const required of [DEFAULT_STATUSES[0], DEFAULT_STATUSES[2]]) {
		if (chars.has(required.char)) continue;
		let id = required.id;
		while (ids.has(id)) id += "-x";
		out.unshift({ ...required, id });
	}
	return out;
}

/** Settings from older saves or minimal hosts may not have statuses yet. */
export function statusList(settings: {
	statuses?: readonly TaskStatusDefinition[];
}): readonly TaskStatusDefinition[] {
	return settings.statuses ?? DEFAULT_STATUSES;
}

export function statusForChar(
	statuses: readonly TaskStatusDefinition[] | undefined,
	char: string | undefined,
): TaskStatusDefinition | undefined {
	if (char === undefined) return undefined;
	const wanted = char === "X" ? "x" : char;
	return (statuses ?? DEFAULT_STATUSES).find((status) => status.char === wanted);
}

/** Unknown characters keep the old rule: blank is open, anything else is done. */
export function resolveStatus(
	statuses: readonly TaskStatusDefinition[],
	char: string,
): { status: string; statusType: StatusType } {
	const known = statusForChar(statuses, char);
	if (known) return { status: known.char, statusType: known.type };
	return { status: char, statusType: char === " " ? "open" : "done" };
}

/** Progress counts completed work; a cancelled task is closed but never progress. */
export function countsAsProgress(task: { checked: boolean; statusType?: StatusType }): boolean {
	return task.checked && task.statusType !== "cancelled";
}

/** The status shown for a task; tasks without a checkbox only have open or done. */
export function taskStatusOf(
	statuses: readonly TaskStatusDefinition[] | undefined,
	task: { checkbox: boolean; checked: boolean; status?: string },
): TaskStatusDefinition | undefined {
	if (task.checkbox && task.status !== undefined) return statusForChar(statuses, task.status);
	return statusForChar(statuses, task.checked ? "x" : " ");
}

/** The status a checkbox toggles to when completed or reopened. */
export function completionStatus(
	statuses: readonly TaskStatusDefinition[],
	done: boolean,
): TaskStatusDefinition {
	return statuses.find((status) => status.char === (done ? "x" : " "))!;
}
