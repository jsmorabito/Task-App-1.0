import { z } from 'zod';
import {
  archiveAllInbox,
  archiveInbox,
  inboxUnreadCount,
  listInbox,
  markAllInboxRead,
  markInboxRead,
  markInboxUnread,
  unarchiveInbox,
} from '../../services/inbox';
import { issueRef } from '../../services/schemas';
import { router, sessionProcedure as procedure } from '../trpc';

const refs = z.object({ refs: z.array(issueRef).min(1) });

export const inboxRouter = router({
  list: procedure.query(({ ctx }) => listInbox(ctx.actor)),
  unreadCount: procedure.query(({ ctx }) => inboxUnreadCount(ctx.actor)),
  markRead: procedure
    .input(refs)
    .mutation(({ ctx, input }) => markInboxRead(input.refs, ctx.actor)),
  markUnread: procedure
    .input(refs)
    .mutation(({ ctx, input }) => markInboxUnread(input.refs, ctx.actor)),
  archive: procedure.input(refs).mutation(({ ctx, input }) => archiveInbox(input.refs, ctx.actor)),
  unarchive: procedure
    .input(refs)
    .mutation(({ ctx, input }) => unarchiveInbox(input.refs, ctx.actor)),
  markAllRead: procedure.mutation(({ ctx }) => markAllInboxRead(ctx.actor)),
  archiveAll: procedure
    .input(z.object({ readOnly: z.boolean().default(false) }))
    .mutation(({ ctx, input }) => archiveAllInbox(input, ctx.actor)),
});
