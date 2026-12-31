# Spec Delta

## ADDED Requirements

### Requirement: Workspace commands

The palette SHALL offer a command to switch to each other workspace the person is in, and one to create a workspace. Issue search SHALL only cover the current workspace.

#### Scenario: Switch

- **WHEN** a person types another workspace's name and presses Enter
- **THEN** that workspace opens

#### Scenario: Only one workspace

- **WHEN** a person is in one workspace
- **THEN** no switch command is listed, and "New workspace" is
