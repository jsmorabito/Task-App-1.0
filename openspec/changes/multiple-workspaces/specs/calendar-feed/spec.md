# Spec Delta

## ADDED Requirements

### Requirement: A feed covers one workspace

Each workspace SHALL have its own feed address and token, and a feed SHALL only contain that workspace's issues. Settings SHALL show the current workspace's. One workspace's token SHALL NOT open another's feed. The address from before the upgrade, and `CALENDAR_TOKEN`, SHALL keep opening the first workspace's feed only.

#### Scenario: Two feeds

- **WHEN** a person subscribes to the feeds of "Tasks" and Acme
- **THEN** each calendar shows only its workspace's issues, linking to that workspace

#### Scenario: Other workspace's token

- **WHEN** Acme's address is requested with the token of "Tasks"
- **THEN** the response is 404
