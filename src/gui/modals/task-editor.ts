import { taskColorResolver } from "../../core/task-colors";
import { calendarColorField } from "./calendar-color-field";
import { priorityField } from "./priority-field";
import { attachNoteLinkSuggest } from "../components/note-link-suggest";
import { TaskDeferralModal } from "./task-deferral";
import { mountTaskDialog, taskSection } from "./task-dialog";
import { renderCompletionCheckbox } from "../components/completion-checkbox";
import { renderSubtaskEditor } from "../components/subtask-editor";
import { App, normalizePath } from "obsidian";
import type { TaskActions } from "../../application/task-actions";
import type { ScannedTask, Schedule } from "../../core/types";
import { taskWording } from "../../core/task-edits";
import { scheduleFields } from "./schedule-fields";
import { scheduleSummary } from "../components/task-schedule-summary";
import { isDeferred } from "../../core/task-deferral";
import { projectDestination } from "./project-destination";
import { statusForChar, statusList, taskStatusOf } from "../../core/task-status";
import type { TaskDetails } from "../../core/task-edits";

let titleSequence = 0;

/** Build the edit form into a panel. `close` dismisses this frame; `openChild` stacks a subtask. */
export function renderTaskEditor(
	panel: HTMLElement,
	app: App,
	plugin: TaskActions,
	task: ScannedTask,
	close: () => void,
	openChild: (task: ScannedTask, onUpdated: () => void) => void,
	startAtSchedule = false,
): HTMLElement {
	panel.addClass("tl-task-editor", "tl-task-modal");
	const dialog = panel.createDiv();
	const { header, heading, body, actions } = mountTaskDialog(
		dialog,
		startAtSchedule ? "Schedule task" : "Edit task",
	);
	heading.id = "tl-editor-title-" + String(++titleSequence);
	const dismiss = header.createEl("button", {
		text: "×",
		cls: "tl-editor-close",
		attr: { type: "button", "aria-label": "Close", title: "Close" },
	});
	dismiss.onclick = () => close();
	let path = task.path;
	let statusField: HTMLSelectElement | undefined;
	const details = taskSection(body, "Task");
	const text = details.createEl("textarea", {
		cls: "tl-task-input tl-task-wording",
		attr: { "aria-label": "Task", rows: "3", ...(startAtSchedule ? {} : { autofocus: "" }) },
	});
	text.value = taskWording(task.raw);
	// A task occupies one Markdown line. The editor wraps it and accepts multiline paste.
	text.addEventListener("keydown", (event) => {
		if (event.key === "Enter" && !event.isComposing) event.preventDefault();
	});
	text.addEventListener("input", () => {
		const oneLine = text.value.replace(/\n+/g, " ");
		if (oneLine === text.value) return;
		const caret = text.value.slice(0, text.selectionStart).replace(/\n+/g, " ").length;
		text.value = oneLine;
		text.setSelectionRange(caret, caret);
	});
	attachNoteLinkSuggest(text, app, () => path);
	const meta = details.createDiv("tl-task-detail-actions");
	const status = meta.createDiv("tl-task-status");
	const statusLabel = status.createEl("label");
	const statusText = statusLabel.createSpan({
		text: task.checked ? "Completed" : "Mark complete",
	});
	const check = renderCompletionCheckbox(
		statusLabel,
		task,
		(item) => plugin.complete(item),
		() => {
			statusText.textContent = "Completed";
			if (statusField) statusField.value = "x";
		},
	);
	statusLabel.prepend(check);
	status.title = "Completion saves immediately. Other edits use Save changes.";
	meta.createEl("button", {
		text: "View in note ↗",
		cls: "tl-quiet-button",
		attr: { title: "Open the task in its note. Your draft stays open." },
	}).onclick = () => void plugin.reveal(task);
	details.createEl("small", {
		cls: "tl-field-hint",
		text: "Completion and deletion save immediately. Other edits save below.",
	});
	const progress = taskSection(body, "Status and notes");
	const currentStatus = taskStatusOf(plugin.settings.statuses, task);
	if (task.checkbox) {
		const row = progress.createEl("label", { cls: "tl-settings-row" });
		row.createSpan({ text: "Status" });
		statusField = row.createEl("select", { attr: { "aria-label": "Status" } });
		for (const item of statusList(plugin.settings))
			statusField.createEl("option", { value: item.char, text: item.name });
		if (task.status !== undefined && !statusForChar(plugin.settings.statuses, task.status))
			statusField.createEl("option", { value: task.status, text: `Custom [${task.status}]` });
		statusField.value = task.status ?? currentStatus?.char ?? " ";
	}
	const noteField = (label: string, value: string | undefined, hint: string) => {
		const field = progress.createEl("label", { cls: "tl-note-field" });
		field.createSpan({ text: label });
		const input = field.createEl("textarea", {
			cls: "tl-task-input",
			attr: {
				"aria-label": label,
				rows: "2",
				placeholder: hint,
				...(task.checkbox ? {} : { disabled: "" }),
			},
		});
		input.value = value ?? "";
		input.addEventListener("keydown", (event) => {
			if (event.key === "Enter" && !event.isComposing) event.preventDefault();
		});
		return input;
	};
	const descriptionField = noteField("Description", task.description, "What is this about?");
	const resolutionField = noteField("Resolution / notes", task.resolution, "How did it end? Optional.");
	if (!task.checkbox)
		progress.createEl("small", {
			cls: "tl-field-hint",
			text: "Status and notes are saved under Markdown checkbox tasks.",
		});
	const readDetails = (): TaskDetails | undefined => {
		if (!task.checkbox) return undefined;
		const result: TaskDetails = {};
		if (statusField && statusField.value !== (task.status ?? " ")) {
			result.status = statusField.value;
			result.statusType = statusForChar(plugin.settings.statuses, statusField.value)?.type;
		}
		if (descriptionField.value.trim() !== (task.description ?? ""))
			result.description = descriptionField.value;
		if (resolutionField.value.trim() !== (task.resolution ?? ""))
			result.resolution = resolutionField.value;
		return Object.keys(result).length ? result : undefined;
	};
	const scheduleSection = taskSection(body, "Schedule");
	const currentSchedule = scheduleSection.createSpan({
		cls: "tl-schedule-summary tl-editor-schedule",
		attr: { "aria-live": "polite" },
	});
	const showSchedule = (schedule: Schedule) => {
		const summary = scheduleSummary(schedule, plugin.settings, isDeferred(task));
		currentSchedule.textContent = summary.label;
		currentSchedule.dataset.state = summary.state;
	};
	showSchedule(task);
	const fields = scheduleFields(scheduleSection, task, showSchedule);
	scheduleSection.createEl("button", {
		text: "Clear schedule",
		cls: "tl-clear-schedule tl-quiet-button",
	}).onclick = () => fields.clear();
	const note = taskSection(body, "Note");
	const destination = projectDestination(note, app, plugin, path, (next) => {
		path = next;
	});
	const options = taskSection(body, "Task options");
	const readPriority = priorityField(options, plugin.settings, task.priority);
	const readColor = calendarColorField(
		options,
		task.color,
		() => plugin.settings.projectColors?.[path],
		() => taskColorResolver(plugin.allTasks()).inherited(task),
	);
	let previousPath = path;
	let followingSubtasks = false;
	const subtasks = task.checkbox
		? renderSubtaskEditor(
				taskSection(body, "Subtasks"),
				app,
				plugin,
				task,
				(child, onUpdated) => openChild(child, onUpdated),
				() => path,
				(selected) => {
					if (task.path !== normalizePath(plugin.settings.standaloneNote)) return;
					const target = selected[0]?.path;
					if (target) {
						if (!followingSubtasks) previousPath = path;
						path = target;
						destination.update(
							target,
							"This parent moves here when you save. Existing subtasks stay in this note. Remove the selections to choose another destination.",
						);
					} else if (followingSubtasks) {
						path = previousPath;
						destination.update(path);
					}
					followingSubtasks = !!target;
				},
			)
		: { drafts: [], selected: [], flushDraft: () => {} };
	const secondary = actions.createDiv("tl-editor-secondary-actions");
	const primary = actions.createDiv("tl-editor-primary-actions");
	const defer = secondary.createEl("button", { text: "Can’t schedule now", cls: "tl-defer-from-dialog" });
	defer.disabled = task.checked;
	defer.onclick = () => {
		if (!text.value.trim()) {
			text.focus();
			return;
		}
		new TaskDeferralModal(app, plugin, task, {
			text: text.value,
			path,
			save: (reason) => {
				subtasks.flushDraft();
				return plugin.editTask(
					task,
					text.value,
					path,
					{ priority: readPriority(), color: readColor() },
					subtasks.drafts,
					subtasks.selected,
					reason,
					readDetails(),
				);
			},
			onSaved: () => close(),
		}).open();
	};
	const remove = secondary.createEl("button", {
		text: "Delete task",
		cls: "tl-delete-task mod-warning",
		attr: {
			title: "Removes this task’s line from its source note. Subtasks and other note content remain.",
		},
	});
	primary.createEl("button", { text: "Cancel" }).onclick = () => close();
	const save = primary.createEl("button", { text: "Save changes", cls: "mod-cta" });
	const setBusy = (busy: boolean) => {
		save.disabled = busy;
		remove.disabled = busy;
		defer.disabled = busy || task.checked;
		check.disabled = busy || task.checked;
	};
	remove.onclick = () => {
		setBusy(true);
		void plugin
			.deleteTask(task)
			.then((deleted) => {
				if (deleted) close();
				else setBusy(false);
			})
			.catch(() => setBusy(false));
	};
	save.onclick = () => {
		const schedule = fields.read();
		if (schedule) {
			schedule.priority = readPriority();
			schedule.color = readColor();
		}
		if (!schedule) return;
		if (!text.value.trim()) {
			text.focus();
			return;
		}
		subtasks.flushDraft();
		setBusy(true);
		void plugin
			.editTask(
				task,
				text.value,
				path,
				schedule,
				subtasks.drafts,
				subtasks.selected,
				undefined,
				readDetails(),
			)
			.then((ok) => {
				if (ok) close();
				else setBusy(false);
			})
			.catch(() => setBusy(false));
	};
	if (startAtSchedule) {
		body.prepend(scheduleSection);
		const due = scheduleSection.querySelector<HTMLInputElement>('input[type="date"]');
		due?.setAttribute("autofocus", "");
		due?.focus();
	} else text.focus();
	return heading;
}
