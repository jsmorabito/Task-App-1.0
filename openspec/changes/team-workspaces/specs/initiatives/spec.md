# Spec Delta

## MODIFIED Requirements

### Requirement: Delete an initiative

The system SHALL allow the owner and admins to delete an initiative, which is permanent. Deleting an initiative SHALL NOT delete or change its projects.
Deleting a project SHALL remove it from every initiative it belonged to, leaving those initiatives otherwise
unchanged.

#### Scenario: Delete an initiative with projects

- **WHEN** an initiative with two projects is deleted
- **THEN** it no longer exists, and both projects still exist unchanged

#### Scenario: Delete a project in an initiative

- **WHEN** a project that belongs to an initiative is deleted
- **THEN** the initiative still exists and no longer lists that project

#### Scenario: Member deletes an initiative

- **WHEN** a member tries to delete an initiative
- **THEN** the request is refused and the initiative is unchanged
