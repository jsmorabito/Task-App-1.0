# Spec Delta

## MODIFIED Requirements

### Requirement: Feed access

The feed SHALL require a `?token=`: `CALENDAR_TOKEN` when that setting is present, otherwise a value derived
from `SESSION_SECRET`, for the owner, so the feed is available with no extra setting wherever sign-in is enabled. Every other
person SHALL have their own token derived from `SESSION_SECRET`, which works only while their account is active.
Each token SHALL open the same feed. Only when
neither is set (sign-in off) SHALL the feed be open. A refused request SHALL get 404.

#### Scenario: Wrong or missing token

- **WHEN** a token is required and a request has no token or a different one
- **THEN** the response is 404

#### Scenario: Sign-in enabled, no calendar token

- **WHEN** sign-in is enabled and `CALENDAR_TOKEN` is not set
- **THEN** the feed works with the derived token, and Settings shows the URL containing it

#### Scenario: Revoke

- **WHEN** `CALENDAR_TOKEN` is set to a new value
- **THEN** the owner's URLs with the previous token get 404

#### Scenario: Deactivated person

- **WHEN** a person is deactivated
- **THEN** their feed URL gets 404 and other people's keep working

#### Scenario: Upgrade

- **WHEN** a server is upgraded with its settings unchanged
- **THEN** the owner's existing calendar subscription keeps working

### Requirement: Subscribe from Settings

Settings SHALL show each signed-in person their own full feed URL, a way to copy it, and a `webcal://` link that opens
the device's calendar subscription.

#### Scenario: Subscribe

- **WHEN** a person opens Settings on the hosted app
- **THEN** they see the feed URL with their own token, Copy, and Subscribe
