# agent-chat Specification

## Purpose

An in-app agent, like Linear's ⌘J chat: the owner asks questions about their work and has it changed in plain
language, from whatever page they are on, through the same operations MCP exposes.

## Requirements

### Requirement: Open the agent chat

The web app SHALL offer an agent chat panel, opened with ⌘J (Ctrl+J off macOS), from the command palette, from a
sidebar entry, and on desktop from a bar along the bottom of the main panel. On desktop the panel SHALL float above
that bar without navigating away, be expandable, and be hidden (minimized) with Esc, ⌘J or its minimize button. On
phones it SHALL open as a full-height sheet, from the menu bar and from the "…" menu of the issue and project pages.
⌘J SHALL work while a text field has focus, and SHALL toggle the panel.

#### Scenario: Open from anywhere

- **WHEN** the owner presses ⌘J on any page
- **THEN** the chat panel opens over that page with the message field focused, and the page stays where it was

#### Scenario: Hide and reopen

- **WHEN** the panel is open and the owner presses ⌘J or Esc in it
- **THEN** the panel hides and its chat is kept, so reopening shows the same chat

#### Scenario: Phone

- **WHEN** the agent chat is opened on a phone
- **THEN** it is a full-height sheet that ends above the on-screen keyboard

### Requirement: Open chats as tabs

On desktop, several chats SHALL be open at once, each a tab in the bottom bar (titled like the chat), with the Agent
button and the chat history beside them. Choosing a tab SHALL show that chat; choosing the shown one SHALL hide the
panel. A chat that is not shown SHALL keep working, and its tab SHALL show that it is working, then that it has an
unseen reply until it is shown. Closing a chat SHALL remove its tab but keep it in the history. Open tabs SHALL be
remembered by the browser.

#### Scenario: Keep working in the background

- **WHEN** the owner sends a message in one chat and switches to another tab before the reply finishes
- **THEN** the first chat's reply completes, its tab shows it was working and then an unseen reply, and showing it
  clears that

#### Scenario: Close a chat

- **WHEN** the owner closes a chat's tab
- **THEN** the tab is gone, the next open chat is shown (or the panel hides if none is left), and the chat is still in
  the history

#### Scenario: Reload

- **WHEN** the owner reloads the app with two chats open
- **THEN** both tabs are back, and a tab whose chat was deleted is not

### Requirement: Page context

When the panel is opened on an issue, project or initiative page (including the inbox preview of an issue), it SHALL
show a chip naming that record, and messages sent while the chip is present SHALL give the agent that record as
context, so "this issue" or "this project" refers to it. The owner SHALL be able to remove the chip, after which
messages carry no page context. The chip SHALL follow navigation while the panel stays open.

#### Scenario: Ask about the current issue

- **WHEN** the owner is on TSK-12 and asks "summarize this and list what's blocking it"
- **THEN** the agent answers about TSK-12 without being told its identifier

#### Scenario: Remove the context

- **WHEN** the owner removes the chip and sends a message
- **THEN** the agent receives no page record with that message

### Requirement: Streamed replies with visible steps

The agent's reply SHALL stream into the panel as it is produced. Each operation it performs SHALL be shown as a step
in the reply (what it did, and a link to the issue, project or initiative it touched), including failed operations
with their error. The owner SHALL be able to stop a reply in progress; operations already completed SHALL stay done.
A run SHALL perform at most a fixed number of steps and then stop with what it has.

#### Scenario: Agent changes an issue

- **WHEN** the owner asks "move TSK-12 to In Progress and make it high priority"
- **THEN** the reply shows the update step linking to TSK-12, and TSK-12 has the new status and priority

#### Scenario: Operation fails

- **WHEN** an operation the agent attempts is rejected (for example an unknown status)
- **THEN** the step shows the error, the data is unchanged by it, and the agent may explain or retry in its reply

#### Scenario: Stop

- **WHEN** the owner stops a reply in progress
- **THEN** streaming ends, the partial reply is kept in the chat, and no further operations run

### Requirement: What the agent may do

The agent SHALL be able to perform exactly the operations available over MCP, with the same inputs, validation and
results, and nothing else. It SHALL NOT be able to permanently delete or trash issues, projects or initiatives.
Every write it makes SHALL go through the same rules as any other write, so activity history, Obsidian sync and
change events behave as for an MCP write.

#### Scenario: Same validation as MCP

- **WHEN** the agent sets a milestone on an issue in a different project
- **THEN** the write behaves exactly as the same MCP call would (the issue's project follows the milestone)

#### Scenario: No delete

- **WHEN** the owner asks the agent to delete an issue
- **THEN** no issue is deleted or trashed, and the agent says it can't do that

### Requirement: Attribution of agent writes

Writes made by the agent chat SHALL be attributed to the source `agent-chat`: the issue's activity timeline SHALL show
them as made by the agent, distinct from the owner and from MCP. Because the owner asked for them, they SHALL NOT
create inbox events. Label names in agent writes SHALL be handled as strictly as the owner's (an unknown group label is
refused, not silently dropped).

#### Scenario: Activity shows the agent

- **WHEN** the agent changes an issue's priority
- **THEN** the issue's activity shows the change attributed to the agent

#### Scenario: Not in the inbox

- **WHEN** the agent creates or changes an issue from the chat
- **THEN** that issue does not appear in the inbox because of it

### Requirement: Chat history

Each chat and its messages, including the steps shown, SHALL be stored. The panel SHALL list past chats newest first
(by last activity), with a title taken from the first message until the owner renames it. Reopening a chat SHALL show
it as it was and SHALL let the owner continue it, the agent seeing the earlier messages. The owner SHALL be able to
start a new chat, rename a chat and delete a chat; deleting a chat SHALL NOT undo anything the agent did in it.

#### Scenario: Continue a past chat

- **WHEN** the owner reopens yesterday's chat and asks a follow-up that refers to it
- **THEN** the agent answers with the earlier messages in view

#### Scenario: Delete a chat

- **WHEN** the owner deletes a chat in which the agent created an issue
- **THEN** the chat is gone from the list and the issue still exists

#### Scenario: New chat

- **WHEN** the owner starts a new chat
- **THEN** the agent sees none of the previous chat's messages

### Requirement: Access and model configuration

The agent chat SHALL be available only to a signed-in owner (when sign-in is enabled), through the browser session;
the API token SHALL NOT open it. The model SHALL be chosen by server configuration: an OpenAI-compatible endpoint (such
as Ollama or LM Studio), Anthropic with an API key, or the owner's Claude plan through Claude Code. Through Claude Code
the agent SHALL have only Task App's operations — no shell, file or web tools — and SHALL NOT load the machine's Claude
Code settings. When no agent model is configured, the panel SHALL still open and SHALL say that
the agent is not configured and what to set, and sending SHALL be disabled. A failure reaching the model SHALL be
shown in the chat as an error, without losing the owner's message.

#### Scenario: Not signed in

- **WHEN** a request to the agent arrives without a valid session while sign-in is enabled
- **THEN** it is refused with 401 and no model call is made

#### Scenario: Not configured

- **WHEN** the owner opens the panel and no agent model is configured
- **THEN** the panel explains which settings to set, and the message field cannot send

#### Scenario: Claude plan

- **WHEN** the server is configured to use Claude Code and its machine is signed in to a Claude plan
- **THEN** the agent works with no API key, and asking it to run a shell command gets a refusal, not a command run

#### Scenario: Model unreachable

- **WHEN** the configured model endpoint cannot be reached
- **THEN** the chat shows an error on that message and the owner's message stays in the chat to retry
