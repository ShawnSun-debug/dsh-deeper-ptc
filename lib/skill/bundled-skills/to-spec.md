# To Spec

Turn the current conversation into a spec: no interview, just synthesis of what has already been discussed. In the Deeper PTC kickoff this runs after `deeper-ptc-grill`; do not reopen the interview. After the spec is confirmed, `deeper-ptc-to-tickets` breaks it into tickets and the kickoff then publishes them to the workspace shared board by default.

## Pick the output form

The kickoff already asked the user which form they want. Use that answer:

- **Local executable tickets** → write the spec to `.scratch/<feature-slug>/spec.md`.
- **Matt Pocock engineering flow** → follow `docs/agents/issue-tracker.md` for where the spec lives. If that file is missing, the setup has not happened: ask the user to run `/setup-matt-pocock-skills` (or otherwise finish that setup) before publishing.

If the conversation does not record the chosen form, ask with a `ui_card` question card before writing anything.

## Process

1. Explore the repo to understand the current state of the codebase, if you haven't already. Use the project's domain glossary vocabulary throughout the spec, and respect any ADRs in the area you're touching.

2. Sketch out the seams at which you're going to test the feature. Existing seams should be preferred to new ones. Use the highest seam possible. If new seams are needed, propose them at the highest point you can. The fewer seams across the codebase, the better - the ideal number is one.

Check with the user that these seams match their expectations.

3. Write the spec using the template below. In the local form, write the file; in the tracker form, publish it and apply the `ready-for-agent` triage label unless the tracker doc says otherwise.

4. Confirm the finished spec with the user before moving on, then hand it to `deeper-ptc-to-tickets`.

<spec-template>

## Problem Statement

The problem that the user is facing, from the user's perspective.

## Solution

The solution to the problem, from the user's perspective.

## User Stories

A LONG, numbered list of user stories. Each user story should be in the format of:

1. As an <actor>, I want a <feature>, so that I have a <benefit>

<user-story-example>
1. As a mobile bank customer, I want to see balance on my accounts, so that I can make better informed decisions about my spending
</user-story-example>

This list of user stories should be extremely extensive and cover all aspects of the feature.

## Implementation Decisions

A list of implementation decisions that were made. This can include:

- The modules that will be built/modified
- The interfaces of those modules that will be modified
- Technical clarifications from the developer
- Architectural decisions
- Schema changes
- API contracts
- Specific interactions

Do NOT include specific file paths or code snippets. They may end up being outdated very quickly.

Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it within the relevant decision and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.

## Testing Decisions

A list of testing decisions that were made. Include:

- A description of what makes a good test (only test external behavior, not implementation details)
- Which modules will be tested
- Prior art for the tests (i.e. similar types of tests in the codebase)

## Out of Scope

A description of the things that are out of scope for this spec.

## Further Notes

Any further notes about the feature.

</spec-template>
