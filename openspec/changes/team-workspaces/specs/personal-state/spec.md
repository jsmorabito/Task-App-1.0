# Spec Delta

## Purpose

Keeps each person's favorites and checklist their own in a shared workspace, so organizing one's own work never changes a colleague's view.

## ADDED Requirements

### Requirement: Favorites are personal

Each person SHALL have their own favorites, folders and order. Two people SHALL be able to favorite the same thing independently. After the upgrade, existing favorites SHALL be the owner's.

#### Scenario: Same project

- **WHEN** Ana and Sam both favorite one project and Ana removes it
- **THEN** it is still in Sam's favorites

### Requirement: The checklist is personal

Each person SHALL see and change only their own checklist items, on the web, in the agent chat and over MCP. After the upgrade, existing items SHALL be the owner's, and a client using `API_TOKEN` SHALL work with the owner's checklist.

#### Scenario: Separate lists

- **WHEN** Sam adds a checklist item
- **THEN** Ana's checklist doesn't show it

#### Scenario: Someone else's item

- **WHEN** Ana's client asks to change or delete an item that belongs to Sam
- **THEN** it is reported as not found and nothing changes
