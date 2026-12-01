import { z } from 'zod';
import {
  createTriageRuleInput,
  listTriageRulesInput,
  reorderTriageRulesInput,
  updateTriageRuleInput,
} from '../../services/schemas';
import {
  createRule,
  deleteRule,
  listRules,
  reorderRules,
  updateRule,
} from '../../services/triage-rules';
import { procedure, router } from '../trpc';

/** Triage rules (services/triage-rules.ts). Delete is web-only: MCP has no delete tools. */
export const triageRuleRouter = router({
  list: procedure.input(listTriageRulesInput).query(({ input }) => listRules(input)),
  create: procedure.input(createTriageRuleInput).mutation(({ input }) => createRule(input)),
  update: procedure.input(updateTriageRuleInput).mutation(({ input }) => updateRule(input)),
  reorder: procedure.input(reorderTriageRulesInput).mutation(({ input }) => reorderRules(input)),
  delete: procedure.input(z.object({ id: z.uuid() })).mutation(({ input }) => deleteRule(input.id)),
});
