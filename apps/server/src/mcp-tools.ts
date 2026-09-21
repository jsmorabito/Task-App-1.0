// The MCP tools, shared by the stdio server (mcp.ts, local) and the HTTP endpoint
// (routes/mcp.ts, when the app is hosted). Same tools either way.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { addComment, createIssue, getIssue, listIssues, updateIssue } from './services/issues';
import { createIssueInput, issueRef, listIssuesInput, updateIssueInput } from './services/schemas';
import { listTeams } from './services/teams';

const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

// Keep list output compact; get_issue returns the full record.
const summarize = (i: Awaited<ReturnType<typeof listIssues>>[number]) => ({
  identifier: i.identifier,
  title: i.title,
  status: i.state.name,
  priority: i.priority,
  dueDate: i.dueDate,
  labels: i.labels.map((l) => l.name),
  project: i.project?.name ?? null,
});

export function createMcpServer() {
  const server = new McpServer({ name: 'task-app', version: '0.1.0' });

  server.registerTool(
    'list_teams',
    { description: 'List teams and their keys (the prefix of issue identifiers, e.g. TSK).' },
    async () => json(await listTeams()),
  );

  server.registerTool(
    'list_issues',
    {
      description:
        'List issues, newest first. Filter by team key, status name, status type, project, or title text.',
      inputSchema: listIssuesInput.shape,
    },
    async (args) => json((await listIssues(args)).map(summarize)),
  );

  server.registerTool(
    'get_issue',
    {
      description: 'Get one issue with description, comments, sub-issues, and external links.',
      inputSchema: { ref: issueRef.describe('Identifier like TSK-12, or the issue uuid') },
    },
    async ({ ref }) => json(await getIssue(ref)),
  );

  server.registerTool(
    'create_issue',
    {
      description:
        'Create an issue. Priority: 0 none, 1 urgent, 2 high, 3 medium, 4 low. Status by name (default Todo). Description is Markdown.',
      inputSchema: createIssueInput.shape,
    },
    async (args) => json(await createIssue(args)),
  );

  server.registerTool(
    'update_issue',
    {
      description:
        'Update an issue. Omitted fields are unchanged; null clears description/project/dueDate/estimate. `labels` replaces all labels. Move it by setting `state` (e.g. "Done").',
      inputSchema: { ref: issueRef, ...updateIssueInput.shape },
    },
    async ({ ref, ...patch }) => json(await updateIssue(ref, patch)),
  );

  server.registerTool(
    'add_comment',
    {
      description: 'Add a Markdown comment to an issue.',
      inputSchema: { ref: issueRef, body: z.string().min(1) },
    },
    async ({ ref, body }) => json(await addComment(ref, body, 'mcp')),
  );

  return server;
}
