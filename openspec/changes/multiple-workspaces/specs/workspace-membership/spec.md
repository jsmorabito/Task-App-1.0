# Spec Delta

## Purpose

Decides who belongs to each workspace and with what role when one account can be in several, and what the person who runs the server can control.

## ADDED Requirements

### Requirement: One account, a role in each workspace

A person SHALL sign in once for all their workspaces. Each workspace SHALL have exactly one owner and any number of admins and members, and a role SHALL apply only in its workspace. Name and picture SHALL belong to the workspace; email and password SHALL belong to the account.

#### Scenario: Different roles

- **WHEN** Sam is a member of "Tasks" and the owner of Acme
- **THEN** Sam can invite people to Acme, but not to "Tasks"

#### Scenario: Different names

- **WHEN** Sam changes their name in Acme
- **THEN** their name in "Tasks" stays the same

### Requirement: Invite to a workspace

An invite SHALL be for one workspace, and its page SHALL name it. Someone without an account SHALL create one by joining. Someone with an account SHALL join with it, by being signed in as the invited email or by entering that account's password. Wrong passwords there SHALL count towards the sign-in limits. Creating an invite SHALL NOT reveal whether the email has an account in another workspace.

#### Scenario: Existing account

- **WHEN** Ana, who has an account through "Tasks", opens an invite to Acme and confirms
- **THEN** Ana is in both workspaces, with one password, and has the invite's role in Acme

#### Scenario: Signed in as someone else

- **WHEN** Sam is signed in and opens an invite for Ana's email
- **THEN** Sam doesn't join, and the page says who the invite is for

#### Scenario: Already a member

- **WHEN** an admin invites an email that is already in this workspace, removed or not
- **THEN** the invite is refused with that reason

#### Scenario: Name taken

- **WHEN** Ana's name is used by a person or agent in Acme
- **THEN** joining asks for another name, and the link still works

### Requirement: Remove a person from a workspace

Removing a person SHALL end their access to that workspace at once, keep their work and name there, and leave their other workspaces unaffected. An admin SHALL be able to restore them. Nobody SHALL be able to remove a workspace's owner. A person with no workspace left SHALL be signed out and SHALL NOT be able to sign in.

#### Scenario: Still in another workspace

- **WHEN** Acme's owner removes Ana, who is also in "Tasks"
- **THEN** Ana's next request in Acme is refused, and she keeps working in "Tasks" without signing in again

#### Scenario: Last workspace

- **WHEN** Ana is removed from the only workspace she is in
- **THEN** her sessions end and signing in is refused

### Requirement: Password resets can't cross workspaces

An admin SHALL be able to create a password reset link only for someone whose every active workspace they are an admin of. The rule SHALL also hold when the link is used. The server owner SHALL be able to create one for anyone else. Nobody SHALL be able to create one for the server owner. A refusal SHALL NOT name the person's other workspaces.

#### Scenario: Also in another workspace

- **WHEN** Acme's owner asks for a reset link for Ana, who is also in "Tasks", which they don't administer
- **THEN** it is refused, saying the server owner can do it

#### Scenario: Joined another workspace meanwhile

- **WHEN** an admin creates a reset link for Ana, Ana joins a second workspace, and the link is then opened
- **THEN** it no longer works

### Requirement: Server owner controls

The server owner SHALL see every workspace's name, owner and number of members, and every account's email, without seeing the workspaces' content. They SHALL be able to suspend an account, which ends its access to every workspace, and to restore it. The server owner SHALL NOT have access to a workspace they weren't invited to. Nobody else SHALL see this list, and the server owner SHALL NOT be suspendable.

#### Scenario: Someone else's workspace

- **WHEN** Sam creates Acme and the server owner opens its address
- **THEN** they get the same page as anyone who isn't a member

#### Scenario: Suspend

- **WHEN** the server owner suspends Sam, who owns Acme
- **THEN** Sam is signed out everywhere and can't sign in, and Acme keeps working for its other members

#### Scenario: Another workspace's owner

- **WHEN** Acme's owner asks for the server's list of workspaces or accounts, or for the API token
- **THEN** the request is refused

### Requirement: Areas that aren't personal yet

While agent chats, connected apps and the calendar URL aren't per person, they SHALL be available only to the server owner, in every workspace they are a member of.

#### Scenario: Owner of another workspace

- **WHEN** Acme's owner, who isn't the server owner, opens the app before these are per person
- **THEN** they aren't offered the agent chat, connected apps or the calendar URL, and requests for them are refused
