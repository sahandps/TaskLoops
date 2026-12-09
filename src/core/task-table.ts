import { taskStatusOf } from "./task-status";
import type { ScannedTask, TaskStatusDefinition } from "./types";

export type TableSortKey = "task" | "status" | "scheduled" | "note";

export interface TableFilters {
	query: string;
	/** `:open` hides closed tasks, `:all` shows everything, otherwise a status id. */
	status: string;
	sort?: { key: TableSortKey; dir: "asc" | "desc" };
}

function scheduledKey(task: ScannedTask): string {
	return task.due ? task.due + " " + (task.time ?? "") : "";
}

/** Filter and sort for the Table view. Scan order (note, then line) is the default. */
export function tableRows(
	tasks: readonly ScannedTask[],
	statuses: readonly TaskStatusDefinition[],
	filters: TableFilters,
): ScannedTask[] {
	const query = filters.query.trim().toLocaleLowerCase();
	const statusOf = (task: ScannedTask) => taskStatusOf(statuses, task);
	const rows = tasks.filter((task) => {
		if (filters.status === ":open") {
			if (task.checked) return false;
		} else if (filters.status !== ":all" && statusOf(task)?.id !== filters.status) return false;
		if (!query) return true;
		return [task.text, task.description, task.resolution, task.path]
			.filter(Boolean)
			.join("\n")
			.toLocaleLowerCase()
			.includes(query);
	});
	const { sort } = filters;
	if (!sort) return rows;
	const sign = sort.dir === "asc" ? 1 : -1;
	const order = (a: ScannedTask, b: ScannedTask): number => {
		switch (sort.key) {
			case "task":
				return a.text.localeCompare(b.text);
			case "note":
				return a.path.localeCompare(b.path);
			case "status":
				return (
					statuses.findIndex((s) => s.id === statusOf(a)?.id) -
					statuses.findIndex((s) => s.id === statusOf(b)?.id)
				);
			case "scheduled": {
				const left = scheduledKey(a);
				const right = scheduledKey(b);
				// Unscheduled tasks always sort last, whichever direction is chosen.
				if (!left || !right) return !left && !right ? 0 : !left ? 1 / sign : -1 / sign;
				return left.localeCompare(right);
			}
		}
	};
	return rows
		.map((task, index) => ({ task, index }))
		.sort((a, b) => sign * order(a.task, b.task) || a.index - b.index)
		.map(({ task }) => task);
}
