# Spec Delta

## ADDED Requirements

### Requirement: A connection reaches one workspace

Each connection SHALL reach exactly one workspace, named on the consent page and in Settings. When the connector's address names a workspace, the consent page SHALL show that one; otherwise the person SHALL choose among those they can connect, the first being suggested. Issue links in results SHALL open that workspace. A connection SHALL stop working while the person who approved it isn't an active member. Connections made before the upgrade SHALL reach the first workspace.

#### Scenario: Choose

- **WHEN** a person in two workspaces connects Claude through `/mcp` and picks Acme
- **THEN** Claude only sees and changes Acme's work

#### Scenario: Two connectors

- **WHEN** one client is connected at `/mcp/main` and another at `/mcp/acme`
- **THEN** each works in its own workspace, and disconnecting one leaves the other

#### Scenario: Wrong address

- **WHEN** a token for Acme is used at `/mcp/main`
- **THEN** the request is refused
