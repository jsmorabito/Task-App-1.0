# Spec Delta

## Purpose

Lets one server hold several separate workspaces, each with its own people, teams and work, and lets a person move between theirs with one sign-in.

## ADDED Requirements

### Requirement: Create a workspace

Anyone signed in SHALL be able to create a workspace with a name and an address. The creator SHALL become its owner, and SHALL be its only member. It SHALL start with one team, so issues can be created at once. The address SHALL be suggested from the name, contain only lowercase letters, digits and hyphens, be unique on the server, and not change afterwards; the page SHALL say so. After creating, when sign-in is on, the creator SHALL be offered to invite people, which they can skip. The owner and admins SHALL be able to rename the workspace.

#### Scenario: Create

- **WHEN** Sam, a member of "Tasks", creates "Acme" with the address `acme`
- **THEN** Sam is offered to invite people to Acme, and then lands in it as its owner, it has one team and no issues, and nobody else is in it

#### Scenario: Address taken

- **WHEN** someone chooses an address another workspace has
- **THEN** creating is refused with that reason, and nothing is created

### Requirement: Workspaces are separate

A person SHALL only see and change data of workspaces they are an active member of. This SHALL cover the web, the agent chat, MCP, search, counts, pickers, suggestions and exported feeds. Asking for anything that belongs to another workspace SHALL give the same answer as asking for something that doesn't exist. No change SHALL be able to link things of two workspaces. Team identifiers, names of people and agents, and labels SHALL only need to be unique within a workspace.

#### Scenario: Another workspace's issue

- **WHEN** Ana, who is only in "Tasks", asks for an issue of Acme by its id
- **THEN** it is reported as not found

#### Scenario: Same identifier twice

- **WHEN** both workspaces have a TSK-12 and Sam opens TSK-12 in Acme
- **THEN** Sam sees Acme's issue, and an old identifier in the other workspace doesn't change that

#### Scenario: Linking across

- **WHEN** a request in Acme sets an issue's project, assignee, parent or related issue to one from "Tasks"
- **THEN** it is refused and nothing changes

#### Scenario: Not a member

- **WHEN** someone opens the address of a workspace they aren't in, or one that doesn't exist
- **THEN** both show the same page, which doesn't say whether it exists

### Requirement: Switch workspace

The sidebar and the phone menu SHALL show the current workspace and let a person switch to any other they are in, or create one. Two browser tabs SHALL be able to show different workspaces. After a switch, nothing of the previous workspace SHALL be shown, including open tabs, recent issues and agent chats, and returning SHALL bring its open tabs back. Theme and layout choices SHALL stay the same.

#### Scenario: Switch

- **WHEN** Sam picks "Tasks" in the switcher while in Acme
- **THEN** the lists, teams, people and open tabs are those of "Tasks"

#### Scenario: Two tabs

- **WHEN** Sam has Acme in one browser tab and "Tasks" in another, and creates an issue in each
- **THEN** each issue is in the workspace of the tab it was created in

### Requirement: Workspace picture

A workspace's owner and admins SHALL be able to set, change and remove its picture; nobody else SHALL. Everyone in the workspace SHALL see it wherever the switcher shows the workspace, and the first letter of its name while it has none. A picture that can't be read or comes out blank SHALL be refused, keeping the one before.

#### Scenario: Set a logo

- **WHEN** an admin of Acme chooses a logo in Settings → General
- **THEN** Acme shows it in the switcher, and their other workspaces are unchanged

#### Scenario: Blank picture

- **WHEN** an admin chooses a picture with nothing visible in it
- **THEN** they are told it can't be used, and the workspace keeps its picture

### Requirement: Addresses

Every page's address SHALL contain its workspace, and copied links SHALL too. An address without one SHALL open the first workspace. Opening the app itself SHALL show the workspace last used in that browser.

#### Scenario: Link to a colleague

- **WHEN** Sam copies a link to an Acme issue and a colleague in Acme, who last used "Tasks", opens it
- **THEN** the Acme issue opens

#### Scenario: Old link

- **WHEN** someone in the first workspace opens a link saved before the upgrade
- **THEN** the same issue opens as before

#### Scenario: Old link, not in the first workspace

- **WHEN** someone who isn't in the first workspace opens a link without a workspace
- **THEN** it is reported as not found, not opened in another workspace

### Requirement: Existing servers upgrade in place

After upgrading, all existing data, people and roles SHALL be in one first workspace, and nobody SHALL be signed out. Existing links, `API_TOKEN` clients, connected Claude apps, webhooks, the Obsidian sync and calendar subscriptions SHALL keep working on it with no new settings.

#### Scenario: Upgrade

- **WHEN** a server is upgraded with its settings unchanged
- **THEN** everyone finds the same teams, issues, favorites and inbox, with the same role

### Requirement: Integrations target one workspace

Webhooks, connector syncs and the local MCP server SHALL act in the first workspace unless another is named. An unknown workspace SHALL be refused, never replaced by the first. A client using `API_TOKEN` SHALL only reach workspaces the server owner is a member of. The Obsidian sync SHALL only write notes for, and take changes to, its own workspace's issues.

#### Scenario: Webhook

- **WHEN** a webhook names Acme and posts an issue
- **THEN** the issue is created in Acme, and the same external id posted for "Tasks" creates a separate one there

#### Scenario: Mistyped workspace

- **WHEN** a webhook names a workspace that doesn't exist
- **THEN** it gets an error and no issue is created

#### Scenario: Obsidian

- **WHEN** an Acme issue changes and the vault is set to "Tasks"
- **THEN** no note is written

### Requirement: The server owner's Claude plan

When the server's AI runs on the server owner's personal Claude plan, it SHALL NOT be used for workspaces the server owner isn't a member of.

#### Scenario: Someone else's workspace

- **WHEN** an issue is opened in triage in a workspace the server owner isn't in
- **THEN** no suggestion is requested from the model, and none is offered
