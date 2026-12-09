import { captureTimeGridViewport } from "../interactions/calendar-viewport";
import { renderTodayView } from "./today-view";
import { renderDashboardView } from "./dashboard-view";
import {
	captureKanbanScroll,
	renderKanbanView,
	restoreKanbanScroll,
	type KanbanViewState,
} from "./kanban-view";
import { attachTodayClock } from "../interactions/today-clock";
import { applyPlannerTheme } from "../components/planner-theme";
import { TaskDeferralModal } from "../modals/task-deferral";
import { TaskDragController } from "../interactions/task-drag-controller";
import type { DashboardPage, TaskViewState } from "./view-state";
import { renderNotesView } from "./notes-view";
import { renderTableView, type TableViewState } from "./table-view";
import { renderPlannerSidebar } from "../components/planner-sidebar";
import { renderTaskCard } from "../components/task-card";
import { renderViewHeader } from "../components/view-header";
import { ItemView, Notice, Platform, WorkspaceLeaf } from "obsidian";
import type { TaskActions } from "../../application/task-actions";
import type { CalendarScale, ScannedTask } from "../../core/types";
import { todayISO } from "../../core/dates";
import {
	closeTaskEditor,
	detachTaskEditor,
	NotePicker,
	openTaskEditor,
	syncTaskEditor,
} from "../modals/index";
import { renderCalendar } from "../calendar/calendar-view";
import { addPanelDivider } from "../interactions/panel-resize";

export const VIEW_TYPE_TASKLOOPS = "taskloops-view";

export class TaskLoopsView extends ItemView {
	private state: TaskViewState = {
		query: "",
		showDone: false,
		taskFilter: "undated",
		mode: "dashboard",
		noteFilter: "open",
		folder: null,
		expandedNotes: new Set(),
		collapsedNotes: new Set(),
	};
	private kanbanState: KanbanViewState = { group: "schedule", query: "" };
	private tableState: TableViewState = { query: "", status: ":open" };
	private plannerPanel: "calendar" | "tasks" = "calendar";
	scale: CalendarScale;
	anchor = todayISO();
	private dragController = new TaskDragController(
		() => this.contentEl,
		() => {
			if (this.pending) this.render();
		},
	);
	private resizing = false;
	private cancelResize: (() => void) | null = null;
	private pending = false;
	private calendarKey = "";
	disposeCalendar: (() => void) | null = null;
	private disposeToday: (() => void) | null = null;
	private disposeDivider: (() => void) | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		public plugin: TaskActions,
	) {
		super(leaf);
		this.scale =
			Platform.isMobile && plugin.settings.lastScale === "week" ? "day" : plugin.settings.lastScale;
		this.state.mode = plugin.settings.defaultView ?? "dashboard";
		this.state.showDone = plugin.settings.showCompleted ?? false;
	}
	getViewType(): string {
		return VIEW_TYPE_TASKLOOPS;
	}
	getDisplayText(): string {
		return "TaskLoops";
	}
	getIcon(): string {
		return "calendar-days";
	}
	async onOpen(): Promise<void> {
		this.contentEl.addClass("tl-view");
		this.render();
	}
	edit(task: ScannedTask): void {
		openTaskEditor(this.app, this.plugin, task, undefined, this.contentEl);
	}

	async onClose(): Promise<void> {
		closeTaskEditor(this.contentEl);
		this.pending = false;
		this.disposeToday?.();
		this.disposeToday = null;
		this.disposeCalendar?.();
		this.disposeCalendar = null;
		this.disposeDivider?.();
		this.disposeDivider = null;
		this.cancelResize?.();
		this.dragController.clear();
	}

	hasDraggedTask(): boolean {
		return this.dragController.active;
	}

	beginResize(cancel: () => void): void {
		this.resizing = true;
		this.cancelResize = cancel;
	}
	endResize(): void {
		this.resizing = false;
		this.cancelResize = null;
		if (this.pending) this.render();
	}

	setScale(scale: CalendarScale): void {
		this.scale = scale;
		this.plugin.settings.lastScale = scale;
		void this.plugin.saveSettings();
		this.render();
	}

	private showDashboardPage(page: DashboardPage): void {
		this.state.dashboardPage = page;
		this.render();
		const pane = this.contentEl.querySelector<HTMLElement>(".tl-dashboard-pane");
		if (pane) {
			pane.scrollTop = 0;
			pane.querySelector<HTMLElement>("[data-dash-focus=heading]")?.focus({ preventScroll: true });
		}
	}

	private openDashboardView(mode: "today" | "planner", day?: string): void {
		if (day) {
			this.anchor = day;
			this.scale = "day";
		}
		if (mode === "planner") this.plannerPanel = "calendar";
		this.state.mode = mode;
		this.render();
		this.contentEl.querySelector<HTMLElement>(`[data-tl-view="${mode}"]`)?.focus();
	}

	private addDashboardProject(): void {
		const { standaloneNote, projectNotes } = this.plugin.settings;
		const available = this.app.vault
			.getMarkdownFiles()
			.map((file) => file.path)
			.filter((path) => path !== standaloneNote && !projectNotes.includes(path));
		if (!available.length) {
			new Notice("TaskLoops: No more notes to add as projects.");
			return;
		}
		new NotePicker(
			this.app,
			standaloneNote,
			(path) => void this.updateDashboardProject(path, true),
			available,
			"Search notes to add as a project…",
		).open();
	}

	private async updateDashboardProject(path: string, selected: boolean): Promise<void> {
		const settings = this.plugin.settings;
		const previous = settings.projectNotes;
		if (previous.includes(path) === selected) return;
		const next = selected ? [...previous, path] : previous.filter((item) => item !== path);
		settings.projectNotes = next;
		try {
			await this.plugin.saveSettings();
			this.plugin.refreshViews();
		} catch {
			if (settings.projectNotes === next) settings.projectNotes = previous;
			new Notice("TaskLoops: Could not save project notes.");
		}
	}

	render(): void {
		if (this.dragController.active || this.resizing) {
			this.pending = true;
			return;
		}
		this.pending = false;
		const root = this.contentEl;
		applyPlannerTheme(root, this.plugin.settings.theme);
		syncTaskEditor(root, this.plugin.settings.theme);
		const sideScroll = root.querySelector(".tl-task-list")?.scrollTop ?? 0;
		const todayScroll = root.querySelector(".tl-today-pane")?.scrollTop ?? 0;
		const dashboardScroll = root.querySelector(".tl-dashboard-pane")?.scrollTop ?? 0;
		const notesScroll = root.querySelector(".tl-notes-pane")?.scrollTop ?? 0;
		const kanban = root.querySelector<HTMLElement>(".tl-kanban-board");
		const kanbanScroll = kanban ? captureKanbanScroll(kanban) : undefined;
		const tableWrap = root.querySelector<HTMLElement>(".tl-table-wrap");
		const tableWrapScroll = tableWrap
			? { top: tableWrap.scrollTop, left: tableWrap.scrollLeft }
			: undefined;
		const tableSearchFocused =
			root.ownerDocument.activeElement instanceof HTMLInputElement &&
			root.ownerDocument.activeElement.classList.contains("tl-table-search");
		const nextCalendarKey =
			this.scale +
			":" +
			this.anchor +
			":" +
			this.plugin.settings.weekStart +
			":" +
			this.plugin.settings.startHour;
		const preserveCalendar = this.calendarKey === nextCalendarKey;
		const timeViewport = preserveCalendar ? captureTimeGridViewport(root) : undefined;
		const calendarScroll = preserveCalendar
			? root.querySelector(".tl-calendar-content")?.scrollTop
			: undefined;
		this.calendarKey = nextCalendarKey;
		const calendarLeft = preserveCalendar
			? (root.querySelector(".tl-calendar-content")?.scrollLeft ?? 0)
			: 0;
		const active = root.ownerDocument.activeElement;
		const editorHost = detachTaskEditor(root);
		const editorFocus =
			editorHost && active instanceof HTMLElement && editorHost.contains(active) ? active : null;
		const searchFocused = active instanceof HTMLInputElement && active.classList.contains("tl-search");
		const selection = searchFocused ? active.selectionStart : null;
		const kanbanSearchFocused =
			active instanceof HTMLInputElement && active.classList.contains("tl-kanban-search");
		const todayFocus = root.contains(active) ? active?.getAttribute("data-today-focus") : null;
		const dashFocus = root.contains(active) ? active?.getAttribute("data-dash-focus") : null;
		this.disposeToday?.();
		this.disposeToday = null;
		this.disposeDivider?.();
		this.disposeDivider = null;
		this.disposeCalendar?.();
		this.disposeCalendar = null;
		root.empty();
		const restoreEditor = () => {
			if (editorHost) root.append(editorHost);
			syncTaskEditor(root, this.plugin.settings.theme);
			editorFocus?.focus({ preventScroll: true });
		};
		renderViewHeader(root, this.plugin, this.state, () => this.render());
		if (this.state.mode === "dashboard") {
			const page = this.state.dashboardPage ?? { kind: "overview" };
			const pane = renderDashboardView(root, this.plugin, {
				page,
				show: (next) => this.showDashboardPage(next),
				openToday: () => this.openDashboardView("today"),
				openPlanner: (day) => this.openDashboardView("planner", day),
				edit: (task) => this.edit(task),
				addProject: () => this.addDashboardProject(),
				removeProject: (path) => this.updateDashboardProject(path, false),
			});
			pane.scrollTop = dashboardScroll;
			if (dashFocus) {
				const controls = Array.from(
					pane.querySelectorAll<HTMLElement>("[data-dash-focus]:not(:disabled)"),
				);
				const control =
					controls.find((element) => element.dataset.dashFocus === dashFocus) ??
					controls.find(
						(element) => element.dataset.dashFocus === dashFocus.replace(/^complete:/, "edit:"),
					) ??
					controls[0];
				control?.focus({ preventScroll: true });
			}
			if (page.kind === "overview") this.disposeToday = attachTodayClock(root, () => this.render());
			restoreEditor();
			return;
		}
		if (this.state.mode === "kanban") {
			const { board, search } = renderKanbanView(
				root,
				this.plugin,
				this.kanbanState,
				(task) => this.edit(task),
				(task) => new TaskDeferralModal(this.app, this.plugin, task).open(),
				this.dragController,
			);
			if (kanbanScroll) restoreKanbanScroll(board, kanbanScroll);
			if (kanbanSearchFocused) search.focus({ preventScroll: true });
			restoreEditor();
			return;
		}
		if (this.state.mode === "table") {
			const tableScroll = tableWrapScroll;
			const { search } = renderTableView(root, this.plugin, this.tableState, (task) => this.edit(task));
			const wrap = root.querySelector<HTMLElement>(".tl-table-wrap");
			if (wrap && tableScroll) {
				wrap.scrollTop = tableScroll.top;
				wrap.scrollLeft = tableScroll.left;
			}
			if (tableSearchFocused) search.focus({ preventScroll: true });
			restoreEditor();
			return;
		}
		if (this.state.mode === "today") {
			renderTodayView(
				root,
				this.plugin,
				(task) => this.edit(task),
				new Date(),
				(this.state.todayExpanded ??= new Set()),
			);
			const pane = root.querySelector(".tl-today-pane");
			if (pane) pane.scrollTop = todayScroll;
			if (todayFocus) {
				const controls = root.querySelectorAll<HTMLElement>("[data-today-focus]");
				for (const control of controls)
					if (control.getAttribute("data-today-focus") === todayFocus)
						control.focus({ preventScroll: true });
			}
			this.disposeToday = attachTodayClock(root, () => this.render());
			restoreEditor();
			return;
		}
		if (this.state.mode === "notes") {
			renderNotesView(
				root,
				this.plugin,
				this.state,
				(parent, task) => this.card(parent, task),
				() => this.render(),
			);
			const pane = root.querySelector(".tl-notes-pane");
			if (pane) pane.scrollTop = notesScroll;
			if (searchFocused) {
				const input = root.querySelector<HTMLInputElement>(".tl-search");
				input?.focus();
				if (selection !== null) input?.setSelectionRange(selection, selection);
			}
			restoreEditor();
			return;
		}
		const panels = root.createDiv({
			cls: "tl-planner-panels",
			attr: { role: "group", "aria-label": "Planner panels" },
		});
		const layout = root.createDiv({ cls: "tl-planner", attr: { "data-panel": this.plannerPanel } });
		for (const [panel, label] of [
			["calendar", "Calendar"],
			["tasks", "Task list"],
		] as const) {
			panels.createEl("button", {
				text: label,
				attr: { "aria-pressed": String(this.plannerPanel === panel) },
			}).onclick = (event) => {
				this.plannerPanel = panel;
				layout.dataset.panel = panel;
				for (const button of panels.querySelectorAll("button"))
					button.setAttribute("aria-pressed", String(button === event.currentTarget));
			};
		}
		const { matching, list, search } = renderPlannerSidebar(
			layout,
			this.plugin,
			this.state,
			(parent, task) => this.card(parent, task),
			() => this.render(),
			() => new TaskDeferralModal(this.app, this.plugin).open(),
			(element, onDrop) => this.dropTarget(element, onDrop),
		);
		const divider = layout.createDiv({
			cls: "tl-panel-divider",
			attr: {
				role: "separator",
				tabindex: "0",
				"aria-label": "Resize task list and calendar",
				title: "Drag to resize panels · arrow keys adjust · double-click to reset",
			},
		});
		const main = layout.createEl("main", { cls: "tl-calendar", attr: { "aria-label": "Task calendar" } });
		renderCalendar(main, this, matching, timeViewport);
		this.disposeDivider = addPanelDivider(layout, divider, {
			share: this.plugin.settings.panelShare,
			legacyWidth: this.plugin.settings.panelWidth,
			begin: (cancel) => this.beginResize(cancel),
			end: () => this.endResize(),
			save: (share) => {
				this.plugin.settings.panelShare = share;
				delete this.plugin.settings.panelWidth;
				void this.plugin.saveSettings();
			},
		});
		list.scrollTop = sideScroll;
		const scroller = root.querySelector(".tl-calendar-content");
		if (scroller) {
			scroller.scrollTop = calendarScroll ?? 0;
			scroller.scrollLeft = calendarLeft;
		}
		if (searchFocused) {
			search.focus();
			if (selection !== null) search.setSelectionRange(selection, selection);
		}
		restoreEditor();
	}

	card(parent: HTMLElement, task: ScannedTask, compact = false): HTMLElement {
		return renderTaskCard(
			parent,
			task,
			compact,
			this.plugin,
			(task) => this.edit(task),
			(card, task) => this.dragController.makeDraggable(card, task),
			(task) => new TaskDeferralModal(this.app, this.plugin, task).open(),
		);
	}

	dropTarget(el: HTMLElement, onDrop: (task: ScannedTask, event: DragEvent) => void): void {
		this.dragController.dropTarget(el, onDrop);
	}
}
