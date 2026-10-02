# mcp-connector Specification

## Purpose

Lets the owner add Task App as a custom connector in Claude (claude.ai, the desktop and phone apps), which
signs in with OAuth instead of a fixed bearer token, so Claude can read and change tasks from anywhere.

## Requirements

### Requirement: Discoverable OAuth sign-in for /mcp

The system SHALL answer an unauthenticated `/mcp` request with 401 and a `WWW-Authenticate` header pointing at its
protected-resource metadata, and SHALL publish OAuth authorization-server metadata (RFC 8414) whose endpoints are
on the origin the client used. Clients SHALL be able to register themselves (RFC 7591) without a secret.

#### Scenario: Claude adds the connector

- **WHEN** the owner adds `https://<host>/mcp` as a custom connector in Claude
- **THEN** Claude discovers the metadata, registers, and opens Task App's consent page in the browser

### Requirement: The owner approves every connection

The system SHALL issue an authorization code only when the owner, signed in to the web app, clicks Allow on the
consent page, which names the requesting app. Deny SHALL return `access_denied` to the app. A request whose client
is unknown or whose redirect URI isn't one it registered SHALL be refused without redirecting.

#### Scenario: Signed out

- **WHEN** the consent page opens without a session
- **THEN** the login screen is shown first, then the consent page with the same request

#### Scenario: Forged redirect

- **WHEN** an authorization request names a redirect URI the client didn't register
- **THEN** the server shows an error and doesn't redirect

### Requirement: Tokens

The system SHALL exchange a code once, only with the matching client, redirect URI and PKCE (S256) verifier, for an
access token (1 hour) and a refresh token (90 days). Refreshing SHALL revoke the old pair. `/mcp` SHALL accept a live
access token or `API_TOKEN`. Codes and tokens SHALL be stored only as hashes.

#### Scenario: Replay

- **WHEN** a code or a refresh token is used a second time
- **THEN** the token endpoint answers `invalid_grant`

### Requirement: Disconnect

Settings SHALL show the connector URL and list each connected app (name, connected, last used) with Disconnect,
which revokes all its tokens; the app must register and be approved again.

#### Scenario: Disconnect Claude

- **WHEN** the owner clicks Disconnect on "Claude"
- **THEN** Claude's next `/mcp` call gets 401 and it asks to reconnect
