import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { hasApiToken, NO_WORKSPACE, requestAuth, sessionAccount } from '../auth';
import type { Actor } from '../services/actor';
import { BadRequestError, NotFoundError } from '../services/errors';
import { createImage, MAX_IMAGE_BYTES, openImage } from '../services/images';
import { serverOwner } from '../services/users';

/**
 * Images in issues (services/images.ts), for a browser session or the API token. Plain routes: an
 * `<img>` loads them, and tRPC doesn't carry files.
 */
export const fileRoutes = new Hono<{ Variables: { actor: Actor } }>();

// The body is the file itself. Unlike a form, `image/*` makes a browser ask before posting across sites.
fileRoutes.post(
  '/files',
  // Who it is comes first: a stranger's file isn't even read.
  async (c, next) => {
    const { auth, person } = await requestAuth(c);
    if (!auth) return c.json({ error: 'Sign in required' }, 401);
    if (!person) return c.json({ error: NO_WORKSPACE }, 404);
    if (!c.req.header('content-type')?.startsWith('image/')) {
      return c.json({ error: 'Send the image as the body, with its image/… type' }, 415);
    }
    c.set('actor', { workspaceId: person.workspaceId, source: 'user', userId: person.id });
    return next();
  },
  bodyLimit({
    maxSize: MAX_IMAGE_BYTES,
    onError: (c) => c.json({ error: 'Images can be up to 10 MB' }, 413),
  }),
  async (c) => {
    try {
      const bytes = Buffer.from(await c.req.arrayBuffer());
      return c.json(await createImage(bytes, c.get('actor')), 201);
    } catch (error) {
      if (error instanceof BadRequestError) return c.json({ error: error.message }, 400);
      throw error;
    }
  },
);

fileRoutes.get('/files/:id', async (c) => {
  const account = (await sessionAccount(c)) ?? (hasApiToken(c) ? await serverOwner() : null);
  if (!account) return c.json({ error: 'Sign in required' }, 401);
  const id = z.uuid().safeParse(c.req.param('id'));
  if (!id.success) return c.json({ error: 'Image not found' }, 404);
  try {
    const { mime, bytes } = await openImage(id.data, account.id);
    return c.body(new Uint8Array(bytes), 200, {
      'Content-Type': mime,
      'X-Content-Type-Options': 'nosniff',
      // An id's bytes never change.
      'Cache-Control': 'private, max-age=31536000, immutable',
      // Opened in a tab of its own, it can't run anything.
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
  } catch (error) {
    if (error instanceof NotFoundError) return c.json({ error: error.message }, 404);
    throw error;
  }
});
