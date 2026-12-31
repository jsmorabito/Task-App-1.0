# Spec Delta

## Purpose

Lets several people sign in to one self-hosted server with their own accounts. Who belongs to which workspace, and with what role, is the capability `workspace-membership`.

## ADDED Requirements

### Requirement: Sign in with an account

When sign-in is enabled, a person SHALL sign in with their email and password. A failed attempt SHALL NOT reveal whether the email has an account. Repeated failures SHALL be rate limited per address and per account, including guesses sent at the same time, and signing in to one account SHALL NOT allow more guesses at another. While the owner is the only account and has no email, the password alone SHALL be enough.

#### Scenario: Two people

- **WHEN** Ana and Sam sign in with their own emails and passwords
- **THEN** each is signed in as themselves and both see the same teams and issues in a workspace they are both in

#### Scenario: Wrong email or password

- **WHEN** someone signs in with an unknown email, or a known email and a wrong password
- **THEN** both get the same error

#### Scenario: Owner without an email

- **WHEN** the owner is the only account and has set no email
- **THEN** the login page asks only for the password

#### Scenario: Guessing between one's own sign-ins

- **WHEN** Sam guesses Ana's password several times, signs in to his own account and goes on guessing
- **THEN** the earlier guesses still count, and he is locked out for a while

### Requirement: Existing servers upgrade in place

A server configured with `OWNER_PASSWORD_HASH` SHALL have an owner account with that password after upgrading, holding the existing nickname and data. A password later changed in the app SHALL survive restarts. Setting a different `OWNER_PASSWORD_HASH` SHALL replace the owner's password at the next start and clear the owner's email, so that a mistyped one can't keep them out; until they set one again, an email no other account has SHALL sign in as the owner. With sign-in off, every request SHALL act as the owner, and inviting SHALL be unavailable.

#### Scenario: Upgrade

- **WHEN** a one-person server is upgraded with its settings unchanged
- **THEN** the owner signs in with the same password and finds all their data

#### Scenario: Lost owner password

- **WHEN** `OWNER_PASSWORD_HASH` is changed and the server restarts
- **THEN** the owner signs in with the new password, and their earlier sessions no longer work

#### Scenario: Mistyped owner email

- **WHEN** the owner saved a wrong email, `OWNER_PASSWORD_HASH` is changed and the server restarts
- **THEN** the owner signs in with the new password and can set the right email, and other people sign in as before

#### Scenario: Password changed in the app

- **WHEN** the owner changes their password in Settings and the server restarts with the same `OWNER_PASSWORD_HASH`
- **THEN** the password from Settings still works and the old one doesn't

### Requirement: Invite by link

Admins SHALL be able to create an invite to their workspace for an email and a role (admin or member), which gives a link shown once. The link SHALL work once, for 7 days, and SHALL be revocable until used. Someone without an account SHALL choose a name and password, and SHALL then be signed in; someone with one joins with it, as `workspace-membership` describes. There SHALL be no other way to create an account. The workspace's owner MUST have an email before anyone is invited.

#### Scenario: Join

- **WHEN** Sam opens a valid invite link and enters a name and password
- **THEN** Sam has an account with the invite's email and role, and is signed in

#### Scenario: Used, expired or revoked

- **WHEN** someone opens a link that was used, revoked or created more than 7 days ago
- **THEN** no account is created and the page says to ask for a new link

#### Scenario: Name taken

- **WHEN** the chosen name belongs to another person or an agent, in any letter case
- **THEN** joining is refused with that reason, and the link can still be used

#### Scenario: Email already in the workspace

- **WHEN** an admin invites an email that is already in this workspace
- **THEN** the invite is refused

### Requirement: Roles

A workspace SHALL have exactly one owner and any number of admins and members. Everyone in it SHALL be able to see and change all its teams, issues, projects and initiatives. Only the owner and admins SHALL be able to manage people and delete issues, projects and initiatives for good. Nobody SHALL be able to demote or remove the owner.

#### Scenario: Member manages people

- **WHEN** a member tries to invite, change a role, remove someone or create a reset link
- **THEN** the request is refused, and the web shows no such controls

#### Scenario: Member and the trash

- **WHEN** a member deletes an issue
- **THEN** it moves to the trash and can be restored, but the member can't delete it for good

#### Scenario: Protect the owner

- **WHEN** an admin tries to demote or remove the workspace's owner, or create a reset link for them
- **THEN** the request is refused

### Requirement: Change and reset a password

A person SHALL be able to change their password by giving the current one. An admin SHALL be able to create a single-use reset link, valid for 24 hours, for the people `workspace-membership` allows. Either SHALL end that person's other sessions and cancel their unused reset links.

#### Scenario: Reset

- **WHEN** Sam opens a reset link and sets a new password
- **THEN** Sam is signed in, the old password stops working, and Sam's other sessions end

#### Scenario: Password changed while a reset link is out

- **WHEN** Sam changes his password in Settings before using a reset link
- **THEN** the link no longer works

### Requirement: Remove and restore

Removing a person from a workspace SHALL at once end their access to it, and their sessions, connected apps and calendar URL if it was their last. Their issues, comments and history SHALL keep their name, and issues assigned to them SHALL stay assigned. They SHALL NOT be offered as an assignee. Restoring SHALL give back their role and data.

#### Scenario: Remove

- **WHEN** an admin removes Sam, who is signed in
- **THEN** Sam's next request in that workspace is refused, and Sam's comments still show Sam's name

#### Scenario: Restore

- **WHEN** Sam, who was in no other workspace, is restored
- **THEN** Sam can sign in with the same password, and earlier sessions still don't work

### Requirement: Private areas stay private

At no point SHALL one person be able to read or change another's agent chats, connected apps or calendar URL. Any of these that isn't yet per-person SHALL be available only to the server owner. The server's API token, which acts for the server owner, SHALL be shown only to them.

#### Scenario: Before chats are per-person

- **WHEN** a member signs in to a version where agent chats are not yet per-person
- **THEN** they can't list, open or send to any agent chat

#### Scenario: API token

- **WHEN** an admin or a member asks for the API token that Settings shows the server owner
- **THEN** the request is refused
