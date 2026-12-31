## Decisions

- **One mechanism, not flags plus a sidebar.** "Don't show" is the feature flag, and it is each person's own.
- **The item list and the merge are a pure module in `@task-app/shared`** (`sidebar.ts`): the server validates against it, the web
  draws from it. A saved arrangement is merged with the current list on read, so a page added later appears (with its default)
  for people who customized before it existed, and one that is removed disappears.
- **Triage defaults to "Show when badged"**, not hidden: issues that wait there are left out of every list, so a hidden Triage
  would lose them.
- **Agent hidden also hides the bottom bar**, unless a chat is open. Not available to a person (`agent.status`) = not offered at all;
  the server owner still sees it, because the panel tells them how to set it up.
- **The page being viewed always has its row**, hidden or not, so the sidebar never fails to say where you are.
- **`issue.mine` is its own procedure**, not `issue.list` filters: created / subscribed / activity come from the history and the
  subscriptions, and are the caller's own (`sessionProcedure`). It includes issues in triage: one you reported is still yours.
