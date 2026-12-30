# Spec Delta

## MODIFIED Requirements

### Requirement: Attribution of agent writes

Writes made by the agent chat SHALL be attributed to the source `agent-chat` and the person chatting: the issue's activity timeline SHALL show
them as made by the agent, distinct from their own direct changes and from MCP. Because they asked for them, these writes SHALL NOT
create events in their own inbox; subscribed colleagues SHALL see them. Label names in agent writes SHALL be handled as strictly as a person's (an unknown group label is
refused, not silently dropped).

#### Scenario: Activity shows the agent

- **WHEN** the agent changes an issue's priority
- **THEN** the issue's activity shows the change attributed to the agent and the person who asked

#### Scenario: Not in the inbox

- **WHEN** the agent creates or changes an issue from Ana's chat
- **THEN** that issue does not appear in Ana's inbox because of it

### Requirement: Chat history

Each chat and its messages, including the steps shown, SHALL be stored and SHALL be private to the person who started it, admins included. The panel
SHALL list their own past chats newest first
(by last activity), with a title taken from the first message until they rename it. Reopening a chat SHALL show
it as it was and SHALL let them continue it, the agent seeing the earlier messages. They SHALL be able to
start a new chat, rename a chat and delete a chat; deleting a chat SHALL NOT undo anything the agent did in it.

#### Scenario: Continue a past chat

- **WHEN** a person reopens yesterday's chat and asks a follow-up that refers to it
- **THEN** the agent answers with the earlier messages in view

#### Scenario: Delete a chat

- **WHEN** a person deletes a chat in which the agent created an issue
- **THEN** the chat is gone from the list and the issue still exists

#### Scenario: New chat

- **WHEN** a person starts a new chat
- **THEN** the agent sees none of the previous chat's messages

#### Scenario: Someone else's chat

- **WHEN** Ana's client opens, sends to, renames or deletes a chat that belongs to Sam
- **THEN** it is reported as not found, nothing in it is returned, and nothing changes

### Requirement: Access and model configuration

The agent chat SHALL be available only to a signed-in person (when sign-in is enabled), through the browser session;
the API token SHALL NOT open it. The model SHALL be chosen by server configuration: an OpenAI-compatible endpoint (such
as Ollama or LM Studio), Anthropic with an API key, or the owner's Claude plan through Claude Code, which only the owner SHALL be able to use. Through Claude Code
the agent SHALL have only Task App's operations — no shell, file or web tools — and SHALL NOT load the machine's Claude
Code settings. When no agent model is configured, the panel SHALL still open and SHALL say that
the agent is not configured and what to set, and sending SHALL be disabled. A failure reaching the model SHALL be
shown in the chat as an error, without losing the person's message; the model's own error text SHALL be shown only to
the owner and admins.

#### Scenario: Not signed in

- **WHEN** a request to the agent arrives without a valid session while sign-in is enabled
- **THEN** it is refused with 401 and no model call is made

#### Scenario: Not configured

- **WHEN** a person opens the panel and no agent model is configured
- **THEN** the panel explains which settings to set, and the message field cannot send

#### Scenario: Claude plan

- **WHEN** the server is configured to use Claude Code and its machine is signed in to a Claude plan
- **THEN** the agent works with no API key, and asking it to run a shell command gets a refusal, not a command run

#### Scenario: Model unreachable

- **WHEN** the configured model endpoint cannot be reached
- **THEN** the chat shows an error on that message and the person's message stays in the chat to retry

#### Scenario: Member on the owner's Claude plan

- **WHEN** the server uses the owner's Claude plan and a member opens the panel
- **THEN** it says the agent is available only to the owner, sending is disabled, and no model call is made
