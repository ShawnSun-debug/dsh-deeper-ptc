// The plugin's own skills: id and model-facing description.
//
// A file of its own on purpose: after a live update, modules of the previous version may still be in
// memory (scripts/check-live-update.mjs), so new names never join an existing file.

/** `[id, description]` pairs; the body lives in lib/skill/bundled-skills/<id>.md and is registered as deeper-ptc-<id>. */
export const PLUGIN_SKILLS = [
  ['question-cards', 'Ask the user a focused question with ui_card kind question: option design, a recommended default, posting order, answer receipts and interruptions.'],
  ['task-cards', 'Use the Deeper PTC task card for work requests: ask unresolved requirements, file and confirm the card, adjust it, record evidence and close it.'],
  ['grill', 'Grill a plan, design or new project with the user: walk a design tree in frontier rounds, ask through ui_card question cards, verify facts yourself and leave decisions to the user.'],
  ['to-spec', 'Synthesize the current conversation into a spec without re-interviewing: problem, solution, user stories, implementation and testing decisions; write a local .scratch spec or a tracker issue.'],
  ['to-tickets', 'Break a spec or conversation into tracer-bullet tickets with acceptance criteria and Blocked by edges; approve the breakdown with ui_card, write local .scratch ticket files or tracker issues, then publish the tickets to the workspace shared board.'],
  ['sleep', 'Confirm and run deep sleep within one task version: summary rows, round budget, virtual DSH allowance and what ends the authorization.'],
  ['clean-code', 'Design, refactor or review readable code: trace recurring faults to their cause, clarify state ownership and invariants, and verify behaviour.'],
  ['code-video-3d', 'Create or critique code-driven video, animation and 3D models: shots, geometry, materials, lighting, camera motion, timing and render checks.'],
  ['dsh-operations', 'Navigate DSH and Deeper PTC: choose tools, skills, cards, task state or profiles; which cards wait for the user; approvals, quarantined tools and common mistakes.'],
  ['local-web-testing', 'Verify a local web interaction in a real browser: locate controls, trigger the action, check what the user sees and how many requests ran (Playwright).'],
  ['frontend-design', 'Build frontend pages with reliable interaction states: layout, responsive design, forms and stale requests; includes a runnable async query page.'],
  ['ui-visual-design', 'Give an interface a deliberate look: reuse the existing design system, define colour, type and spacing variables with light and dark themes, set hierarchy, keep layouts from jumping, avoid template looks, and self-check; includes a runnable variables and components page.'],
  ['primary-source-research', 'Check claims, numbers, versions and citations against primary sources; includes an HTML passage locator.'],
  ['office-delivery', 'Deliver editable Office outputs with cross-file reconciliation; includes a CSV to Excel and Word monthly report generator.'],
  ['scientific-figures', 'Turn experimental data into scientific figures, statistics tables and ui_card results, handling units, error bars and missing values.'],
  ['windows-wsl', 'Work across Windows and WSL: path mapping and Chinese paths, interop, PowerShell 5.1 pitfalls, encodings and line endings, localhost between the two sides, file locks.'],
  ['dsh-plugin-dev', 'Develop DSH plugins: prompt section vs context cache cost, the PTC SDK schema subset, session projections, slot rendering timing, history replacement, testing a build.'],
  ['virtual-dsh-testing', 'Test plugin, preset, skill or configuration changes in a virtual DSH with the virtual_dsh tool: start with a built package, check it loaded, exercise the behavior in the browser or with the user, iterate, report and clean up.'],
  ['tool-evaluation', 'Evaluate whether an agent picks the right tool, fills its arguments and finishes the task: fixed cases, machine-checkable results, comparing two versions.'],
];
