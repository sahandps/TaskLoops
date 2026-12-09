import { visibleTasks } from "../../application/task-actions";
import type { TaskActions } from "../../application/task-actions";
import { tableRows, type TableFilters, type TableSortKey } from "../../core/task-table";
import { taskStatusOf } from "../../core/task-status";
import { taskDisplayTitle } from "../../core/text";
import type { ScannedTask } from "../../core/types";
import { scheduleSummary } from "../components/task-schedule-summary";

export interface TableViewState extends TableFilters {
	filtersOpen?: boolean;
}

/** A ServiceNow-style grid: task, description, status and resolution, editable in place. */
export function renderTableView(
	root: HTMLElement,
	actions: TaskActions,
	state: TableViewState,
	edit: (task: ScannedTask) => void,
): { search: HTMLInputElement } {
	const settings = actions.settings;
	const pane = root.createEl("main", { cls: "tl-table-pane", attr: { "aria-label": "Task table" } });
	const toolbar = pane.createDiv("tl-table-toolbar");
	const search = toolbar.createEl("input", {
		cls: "tl-table-search",
		type: "search",
		placeholder: "Search tasks, descriptions and notes",
		attr: { "aria-label": "Search table" },
	});
	search.value = state.query;
	const statusLabel = toolbar.createEl("label");
	statusLabel.createSpan({ text: "Status" });
	const statusFilter = statusLabel.createEl("select", { attr: { "aria-label": "Status filter" } });
	statusFilter.createEl("option", { value: ":open", text: "Open tasks" });
	statusFilter.createEl("option", { value: ":all", text: "All tasks" });
	for (const status of settings.statuses)
		statusFilter.createEl("option", { value: status.id, text: status.name });
	statusFilter.value = state.status;
	const columns = toolbar.createDiv({
		cls: "tl-table-columns",
		attr: { role: "group", "aria-label": "Optional columns" },
	});
	for (const [key, label] of [
		["scheduled", "Scheduled"],
		["source", "Source note"],
	] as const) {
		const item = columns.createEl("label", { cls: "tl-table-column-toggle" });
		const box = item.createEl("input", { type: "checkbox" });
		box.checked = settings.tableColumns[key];
		item.createSpan({ text: label });
		box.onchange = () => {
			settings.tableColumns = { ...settings.tableColumns, [key]: box.checked };
			void actions.saveSettings();
			draw();
		};
	}
	const summary = pane.createDiv({ cls: "tl-table-summary", attr: { role: "status" } });
	const wrap = pane.createDiv({ cls: "tl-table-wrap", attr: { tabindex: "0" } });

	function draw() {
		const rows = tableRows(visibleTasks(actions), settings.statuses, state);
		summary.setText(rows.length === 1 ? "1 task" : `${rows.length} tasks`);
		wrap.empty();
		const table = wrap.createEl("table", {
			cls:
				"tl-task-table" +
				(settings.tableColumns.scheduled ? " has-scheduled" : "") +
				(settings.tableColumns.source ? " has-source" : ""),
		});
		const head = table.createEl("thead").createEl("tr");
		const header = (label: string, key?: TableSortKey) => {
			const cell = head.createEl("th", { attr: { scope: "col" } });
			if (!key) {
				cell.setText(label);
				return;
			}
			const active = state.sort?.key === key;
			cell.setAttribute(
				"aria-sort",
				active ? (state.sort?.dir === "asc" ? "ascending" : "descending") : "none",
			);
			const button = cell.createEl("button", {
				cls: "tl-table-sort",
				text: label + (active ? (state.sort?.dir === "asc" ? " ↑" : " ↓") : ""),
				attr: { title: "Sort by " + label.toLowerCase() },
			});
			button.onclick = () => {
				state.sort = !active
					? { key, dir: "asc" }
					: state.sort?.dir === "asc"
						? { key, dir: "desc" }
						: undefined;
				draw();
			};
		};
		header("Task", "task");
		header("Description");
		header("Status", "status");
		header("Resolution / notes");
		if (settings.tableColumns.scheduled) header("Scheduled", "scheduled");
		if (settings.tableColumns.source) header("Source note", "note");
		const body = table.createEl("tbody");
		if (!rows.length) {
			body.createEl("tr").createEl("td", {
				cls: "tl-empty",
				text: "No tasks match",
				attr: { colspan: "6" },
			});
			return;
		}
		for (const task of rows) {
			const row = body.createEl("tr", { cls: task.checked ? "is-done" : "" });
			const title = taskDisplayTitle(task.text);
			const taskCell = row.createEl("td", {
				cls: "tl-table-task-cell" + (task.parentId ? " is-subtask" : ""),
			});
			taskCell.createEl("button", {
				cls: "tl-table-task",
				text: title,
				attr: {
					title: "Open in note · " + task.path,
					"aria-label": "Open " + title + " in its note",
				},
			}).onclick = () => void actions.reveal(task);
			taskCell.createEl("button", {
				cls: "tl-table-edit tl-quiet-button",
				text: "Edit",
				attr: { "aria-label": "Edit " + title },
			}).onclick = () => edit(task);

			const note = (value: string | undefined, label: string, key: "description" | "resolution") => {
				const cell = row.createEl("td");
				const input = cell.createEl("textarea", {
					cls: "tl-table-note",
					attr: {
						rows: "1",
						"aria-label": `${label}: ${title}`,
						placeholder: task.checkbox ? "—" : "",
						...(task.checkbox
							? {}
							: { disabled: "", title: "Notes are saved under checkbox tasks" }),
					},
				});
				input.value = value ?? "";
				input.addEventListener("keydown", (event) => {
					if (event.key === "Enter" && !event.isComposing) {
						event.preventDefault();
						input.blur();
					}
				});
				input.onchange = () => {
					void actions
						.updateTaskDetails(task, { [key]: input.value })
						.then((ok) => {
							if (!ok) input.value = value ?? "";
						})
						.catch(() => {
							input.value = value ?? "";
						});
				};
			};
			note(task.description, "Description", "description");

			const statusCell = row.createEl("td");
			const current = taskStatusOf(settings.statuses, task);
			const select = statusCell.createEl("select", {
				cls: "tl-table-status",
				attr: { "aria-label": "Status: " + title },
			});
			for (const status of settings.statuses)
				select.createEl("option", { value: status.char, text: status.name });
			if (task.checkbox && task.status !== undefined && !current)
				select.createEl("option", { value: task.status, text: `Custom [${task.status}]` });
			select.value = task.checkbox ? (task.status ?? " ") : (current?.char ?? " ");
			select.disabled = !task.checkbox;
			if (!task.checkbox) select.title = "Only checkbox tasks have custom statuses";
			if (current) select.style.setProperty("--status-color", current.color);
			select.onchange = () => {
				const next = settings.statuses.find((status) => status.char === select.value);
				void actions
					.updateTaskDetails(task, { status: select.value, statusType: next?.type })
					.then((ok) => {
						if (!ok) select.value = task.status ?? " ";
					})
					.catch(() => {
						select.value = task.status ?? " ";
					});
			};
			note(task.resolution, "Resolution", "resolution");
			if (settings.tableColumns.scheduled)
				row.createEl("td", {
					cls: "tl-table-scheduled",
					text: scheduleSummary(task, settings).label,
				});
			if (settings.tableColumns.source) {
				row.createEl("td").createEl("button", {
					cls: "tl-task-source",
					text: actions.noteName(task.path) + " ↗",
					attr: { title: "Open " + task.path },
				}).onclick = () => void actions.openNote(task.path, task.line);
			}
		}
	}

	search.oninput = () => {
		state.query = search.value;
		draw();
	};
	statusFilter.onchange = () => {
		state.status = statusFilter.value;
		draw();
	};
	draw();
	return { search };
}
