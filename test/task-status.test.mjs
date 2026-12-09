import { createSuite } from "./harness.mjs";

export default async function run(mod) {
	const { eq, results } = createSuite("custom statuses, notes and table rows");
	const statuses = mod.DEFAULT_STATUSES;

	// Scanning reads the checkbox character as a status.
	const content = [
		"- [ ] Open task",
		"- [/] Fix the kitchen tap",
		"    - Description: Dripping since last week",
		"- [x] Renew car insurance",
		"    - Resolution: Switched provider, saved 40",
		"- [-] Book dentist",
		"    - Resolution: Practice closed",
		"- [?] Custom char",
	].join("\n");
	const file = Object.assign(new mod.TestFile(), { path: "Home.md", extension: "md" });
	const app = {
		metadataCache: {
			getFileCache: () => ({
				listItems: content.split("\n").flatMap((line, index) => {
					const char = mod.checkboxChar(line);
					return char === null ? [] : [{ task: char, position: { start: { line: index } } }];
				}),
			}),
		},
		vault: { cachedRead: async () => content },
	};
	const tasks = await mod.scanFile(app, file, "#task", "checkboxes", statuses);
	eq(tasks.map((t) => [t.status, t.statusType, t.checked]), [
		[" ", "open", false],
		["/", "open", false],
		["x", "done", true],
		["-", "cancelled", true],
		["?", "done", true],
	], "known characters resolve; unknown characters keep the old closed rule");
	eq(tasks[1].description, "Dripping since last week", "description sub-bullet is read");
	eq(tasks[2].resolution, "Switched provider, saved 40", "resolution sub-bullet is read");
	eq(tasks[3].resolution, "Practice closed", "cancelled tasks keep their resolution");
	eq(tasks[0].description, undefined, "tasks without notes have none");

	// Cancelled counts in the total but never as progress.
	eq(mod.noteProgress(tasks.slice(2, 4)).get("Home.md"), { total: 2, completed: 1, percent: 50 },
		"one done and one cancelled task is 50 percent, not 100");
	eq(mod.countsAsProgress({ checked: true, statusType: "cancelled" }), false, "cancelled is not progress");
	eq(mod.countsAsProgress({ checked: true }), true, "tasks without a type behave as before");

	// Checkbox characters are rewritten alone.
	eq(mod.setCheckboxChar("  - [ ] Task 📅 2026-12-10", "/"), "  - [/] Task 📅 2026-12-10", "only the character changes");
	eq(mod.checkboxChar("plain text"), null, "non-tasks have no character");

	// Notes: direct children only, written under the task.
	const block = ["- [ ] Parent", "    - [ ] Child", "        - Resolution: child's note"];
	eq(mod.readTaskNotes(block), {}, "a child's note is not the parent's");
	eq(mod.writeTaskNotes(["- [ ] Task"], { description: "Why", resolution: "Done it" }), [
		"- [ ] Task",
		"    - Description: Why",
		"    - Resolution: Done it",
	], "notes are inserted as indented sub-bullets");
	eq(mod.writeTaskNotes(block, { resolution: "Mine" }), [
		"- [ ] Parent",
		"    - Resolution: Mine",
		"    - [ ] Child",
		"        - Resolution: child's note",
	], "notes go ahead of subtasks and leave the child's note alone");
	eq(mod.writeTaskNotes(["- [ ] T", "    - Description: old", "    - Other bullet"], { description: "new" }), [
		"- [ ] T",
		"    - Description: new",
		"    - Other bullet",
	], "an existing note is replaced in place");
	eq(mod.writeTaskNotes(["- [ ] T", "    - Description: old"], { description: "" }), ["- [ ] T"], "empty text removes the note");
	eq(mod.writeTaskNotes(["- [ ] T"], { description: "a\nb" }), ["- [ ] T", "    - Description: a b"], "line breaks become spaces");
	eq(mod.writeTaskNotes(["> - [ ] Quoted\r"], { description: "x" }), ["> - [ ] Quoted\r", ">     - Description: x\r"], "quotes and CRLF are kept");

	// Status changes, including repeats.
	const done = mod.applyTaskDetails(["- [/] Water plants - Due date: 2026-12-10 <!-- taskloops-repeat:FREQ=DAILY -->"], { checkbox: true, checked: false },
		{ status: "x", statusType: "done" }, "YYYY-MM-DD");
	eq(done[0], "- [x] Water plants - Due date: 2026-12-10 <!-- taskloops-repeat:FREQ=DAILY -->", "status character is rewritten");
	eq(done.length, 2, "completing a repeating task adds its next occurrence");
	const cancelled = mod.applyTaskDetails(["- [ ] Water plants - Due date: 2026-12-10 <!-- taskloops-repeat:FREQ=DAILY -->"], { checkbox: true, checked: false },
		{ status: "-", statusType: "cancelled" }, "YYYY-MM-DD");
	eq(cancelled.length, 1, "cancelling a repeating task does not repeat it");
	const reopened = mod.applyTaskDetails(["- [x] Water plants - Due date: 2026-12-10 <!-- taskloops-repeat:FREQ=DAILY -->"], { checkbox: true, checked: true },
		{ status: " ", statusType: "open" }, "YYYY-MM-DD");
	eq(reopened.length, 1, "reopening a task does not repeat it");
	eq(mod.repeatBlock(["- [x] A - Due date: 2026-12-10 <!-- taskloops-repeat:FREQ=DAILY -->", "    - Resolution: done", "    - Description: keep"], "2026-12-10", "YYYY-MM-DD").slice(1),
		["    - Description: keep"], "the next occurrence starts without a resolution");

	// Settings.
	eq(mod.normalizeStatuses(undefined).map((s) => s.char), [" ", "/", "x", "-"], "defaults");
	const fixed = mod.normalizeStatuses([{ id: "a", name: "Blocked", char: "!", color: "#bf4545", type: "open" }, { id: "b", name: "Dup", char: "!", color: "#000000", type: "open" }]);
	eq(fixed.map((s) => s.char).sort(), [" ", "!", "x"], "Open and Done always exist; duplicate characters are dropped");
	eq(mod.normalizeSettings({ statuses: "bad" }).statuses.length, 4, "invalid saved statuses fall back to defaults");
	eq(mod.normalizeSettings({ defaultView: "table" }).defaultView, "table", "table is a valid default view");

	// Table rows.
	const all = tasks;
	eq(mod.tableRows(all, statuses, { query: "", status: ":open" }).map((t) => t.text), ["Open task", "Fix the kitchen tap"], "open hides closed tasks");
	eq(mod.tableRows(all, statuses, { query: "", status: "cancelled" }).map((t) => t.text), ["Book dentist"], "filter by one status");
	eq(mod.tableRows(all, statuses, { query: "washer practice", status: ":all" }).length, 0, "all words must match as one phrase");
	eq(mod.tableRows(all, statuses, { query: "practice closed", status: ":all" }).map((t) => t.text), ["Book dentist"], "search covers the resolution");
	eq(mod.tableRows(all, statuses, { query: "dripping", status: ":all" }).map((t) => t.text), ["Fix the kitchen tap"], "search covers the description");
	eq(mod.tableRows(all, statuses, { query: "", status: ":all", sort: { key: "status", dir: "desc" } }).map((t) => t.status), ["-", "x", "/", " ", "?"], "status sorts in the configured order");
	const dated = [{ ...all[0], text: "B", due: "2026-12-12" }, { ...all[1], text: "A" }, { ...all[2], text: "C", due: "2026-12-10" }];
	eq(mod.tableRows(dated, statuses, { query: "", status: ":all", sort: { key: "scheduled", dir: "asc" } }).map((t) => t.text), ["C", "B", "A"], "scheduled ascending puts undated last");
	eq(mod.tableRows(dated, statuses, { query: "", status: ":all", sort: { key: "scheduled", dir: "desc" } }).map((t) => t.text), ["B", "C", "A"], "scheduled descending still puts undated last");
	return results;
}
