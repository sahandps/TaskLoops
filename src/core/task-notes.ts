import { indentOf } from "./task-parsing";

export interface TaskNotes {
	description?: string;
	resolution?: string;
}

export type NoteKey = "Description" | "Resolution";

const KEYS: readonly NoteKey[] = ["Description", "Resolution"];
const NOTE_LINE = /^[ \t]*(?:>[ \t]*)*[-*+][ \t]+(Description|Resolution):[ \t]?(.*?)\r?$/i;

function depth(line: string): number {
	return indentOf(line.replace(/>/g, ""));
}

/** A line is the task's own when no shallower line between it and the task owns it. */
function isDirect(block: string[], index: number): boolean {
	const own = depth(block[index]);
	for (let i = index - 1; i >= 1; i--) {
		if (!block[i].trim() || /^\s*(?:>\s*)+$/.test(block[i])) continue;
		if (depth(block[i]) < own) return false;
	}
	return true;
}

function keyOf(line: string): NoteKey | undefined {
	const match = line.match(NOTE_LINE);
	if (!match) return undefined;
	return KEYS.find((key) => key.toLowerCase() === match[1].toLowerCase());
}

/** The task's own `- Description:` and `- Resolution:` sub-bullets; children keep theirs. */
export function readTaskNotes(block: string[]): TaskNotes {
	const notes: TaskNotes = {};
	for (let i = 1; i < block.length; i++) {
		const line = block[i];
		const key = keyOf(line);
		if (!key || !isDirect(block, i)) continue;
		const value = line.match(NOTE_LINE)![2].trim();
		if (!value) continue;
		if (key === "Description") notes.description ??= value;
		else notes.resolution ??= value;
	}
	return notes;
}

/** Whether a line is any task's resolution note, so repeats start without one. */
export function isResolutionLine(line: string): boolean {
	return keyOf(line) === "Resolution";
}

export function validateNoteText(value: string): string {
	const text = value.replace(/\s*[\r\n]+\s*/g, " ").trim();
	if (text.length > 4000) throw new Error("Keep each note under 4,000 characters.");
	return text;
}

/**
 * Set or clear the task's notes. `undefined` leaves a note untouched and an
 * empty string removes it. Notes sit directly under the task, ahead of subtasks.
 */
export function writeTaskNotes(block: string[], notes: TaskNotes): string[] {
	const next = [...block];
	const first = next[0];
	const container = first.match(/^[ \t]*(?:>[ \t]*)*/)?.[0] ?? "";
	const cr = first.endsWith("\r") ? "\r" : "";
	const incoming: Array<[NoteKey, string | undefined]> = [
		["Description", notes.description === undefined ? undefined : validateNoteText(notes.description)],
		["Resolution", notes.resolution === undefined ? undefined : validateNoteText(notes.resolution)],
	];
	let insertAt = 1;
	const inserts: string[] = [];
	for (const [key, value] of incoming) {
		if (value === undefined) continue;
		let at = -1;
		for (let i = 1; i < next.length; i++)
			if (keyOf(next[i]) === key && isDirect(next, i)) {
				at = i;
				break;
			}
		const line = value ? container + "    - " + key + ": " + value + cr : "";
		if (at >= 0) {
			if (line)
				next[at] =
					next[at].replace(/^([ \t]*(?:>[ \t]*)*[-*+][ \t]+).*$/s, "$1") + key + ": " + value + cr;
			else next.splice(at, 1);
		} else if (line) inserts.push(line);
	}
	// Keep the task's wording and its continuation lines together, then the notes.
	while (insertAt < next.length && next[insertAt].startsWith(container + "    Can't schedule now: "))
		insertAt++;
	next.splice(insertAt, 0, ...inserts);
	return next;
}
