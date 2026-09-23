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
import { procedure, router } from '../trpc';

const refs = z.object({ refs: z.array(issueRef).min(1) });

export const inboxRouter = router({
  list: procedure.query(() => listInbox()),
  unreadCount: procedure.query(() => inboxUnreadCount()),
  markRead: procedure.input(refs).mutation(({ input }) => markInboxRead(input.refs)),
  markUnread: procedure.input(refs).mutation(({ input }) => markInboxUnread(input.refs)),
  archive: procedure.input(refs).mutation(({ input }) => archiveInbox(input.refs)),
  unarchive: procedure.input(refs).mutation(({ input }) => unarchiveInbox(input.refs)),
  markAllRead: procedure.mutation(() => markAllInboxRead()),
  archiveAll: procedure
    .input(z.object({ readOnly: z.boolean().default(false) }))
    .mutation(({ input }) => archiveAllInbox(input)),
});
