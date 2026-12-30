# Spec Delta

## MODIFIED Requirements

### Requirement: A signed-in person approves every connection

The system SHALL issue an authorization code only when a person signed in to the web app clicks Allow on the
consent page, which names the requesting app. Deny SHALL return `access_denied` to the app. A request whose client
is unknown or whose redirect URI isn't one it registered SHALL be refused without redirecting.

#### Scenario: Signed out

- **WHEN** the consent page opens without a session
- **THEN** the login screen is shown first, then the consent page with the same request

#### Scenario: Forged redirect

- **WHEN** an authorization request names a redirect URI the client didn't register
- **THEN** the server shows an error and doesn't redirect

#### Scenario: Acts for the person who approved

- **WHEN** Sam connects Claude and Claude assigns an issue to "me"
- **THEN** the issue is assigned to Sam, and the change is recorded as Claude acting for Sam

### Requirement: Tokens

The system SHALL exchange a code once, only with the matching client, redirect URI and PKCE (S256) verifier, for an
access token (1 hour) and a refresh token (90 days). Refreshing SHALL revoke the old pair. `/mcp` SHALL accept a live
access token or `API_TOKEN`. Codes and tokens SHALL be stored only as hashes. An access token SHALL act for the
person who approved it, and SHALL stop working, refresh included, while they are deactivated. `API_TOKEN` SHALL
act for the owner.

#### Scenario: Replay

- **WHEN** a code or a refresh token is used a second time
- **THEN** the token endpoint answers `invalid_grant`

#### Scenario: Deactivated person

- **WHEN** a deactivated person's app calls `/mcp` or refreshes its token
- **THEN** both are refused

### Requirement: Disconnect

Settings SHALL show the connector URL and list each app the signed-in person connected (name, connected, last used) with Disconnect,
which revokes all the tokens it holds for them; the app must register and be approved again.

#### Scenario: Disconnect Claude

- **WHEN** a person clicks Disconnect on "Claude"
- **THEN** Claude's next `/mcp` call gets 401 and it asks to reconnect

#### Scenario: Same app, two people

- **WHEN** Ana disconnects an app that Sam also connected
- **THEN** Sam's connection keeps working

## RENAMED Requirements

- FROM: `### Requirement: The owner approves every connection`
- TO: `### Requirement: A signed-in person approves every connection`
