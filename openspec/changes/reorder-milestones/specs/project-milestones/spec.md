# Spec Delta

## MODIFIED Requirements

### Requirement: List a project's milestones with progress

The system SHALL list a project's milestones in their manual order, each with the number of its issues that
are not canceled and how many of those are completed. A newly created milestone SHALL come last.

#### Scenario: Progress counts

- **WHEN** a milestone has three issues — one completed, one in progress, one canceled
- **THEN** its progress is reported as 1 completed of 2

#### Scenario: Order

- **WHEN** a project's milestones have been reordered, whatever their target dates
- **THEN** they are listed in that order

#### Scenario: New milestones go last

- **WHEN** a milestone is created in a project that already has milestones
- **THEN** it is listed after all of them, regardless of target dates

## ADDED Requirements

### Requirement: Reorder milestones

The system SHALL allow setting the order of a project's milestones by giving the complete list of its milestone
ids in the desired order, from the web UI (by dragging) and from MCP clients.

#### Scenario: Reorder

- **WHEN** a project's milestones A, B, C are reordered to C, A, B
- **THEN** subsequent listings return C, A, B

#### Scenario: Incomplete or foreign list

- **WHEN** a reorder omits one of the project's milestones, repeats one, or includes a milestone of another
  project
- **THEN** the system rejects the request and the order is unchanged
