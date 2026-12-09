import { filterTasksByTag } from "../core/note-grid";
import type { TaskDetails } from "../core/task-edits";
import type { ScannedTask, Schedule, TaskLoopsSettings } from "../core/types";

/** UI-facing actions, shared by the Obsidian plugin and browser preview. */
export interface DailyNoteActions {
	readonly enabled: boolean;
	path(date: string): string;
	exists(date: string): boolean;
	open(date: string): Promise<boolean>;
	createTask(date: string, text: string, schedule: Schedule, reason?: string): Promise<boolean>;
}

export interface TaskActions {
	dailyNotes?: DailyNoteActions;
	settings: TaskLoopsSettings;
	allTasks(): ScannedTask[];
	noteName(path: string): string;
	saveSettings(): Promise<void>;
	refreshViews(): void;
	rescan(): Promise<void>;
	newTask(schedule?: Schedule, path?: string): void;
	schedule(task: ScannedTask, schedule: Schedule): Promise<void>;
	setTaskPriority(task: ScannedTask, priority: string): Promise<void>;
	complete(task: ScannedTask): Promise<boolean>;
	deleteTask(task: ScannedTask): Promise<boolean>;
	reveal(task: ScannedTask): Promise<void>;
	openNote(path: string, line?: number): Promise<boolean>;
	deferTask(task: ScannedTask, reason: string): Promise<boolean>;
	createTask(text: string, path: string, schedule: Schedule, reason?: string): Promise<boolean>;
	editTask(
		task: ScannedTask,
		text: string,
		path: string,
		schedule: Schedule,
		subtasks?: string[],
		existing?: ScannedTask[],
		reason?: string,
		details?: TaskDetails,
	): Promise<boolean>;
	/** Set a task's checkbox status and its Description/Resolution notes. */
	updateTaskDetails(task: ScannedTask, details: TaskDetails): Promise<boolean>;
}

/** Shared task scope for all views; editors and task writes retain the full vault. */
export function visibleTasks(actions: TaskActions): ScannedTask[] {
	return filterTasksByTag(actions.allTasks(), actions.settings.noteTagFilter);
}
