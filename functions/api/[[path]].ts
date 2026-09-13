import { app, type Env } from '../../server.js';

/**
 * Cloudflare Pages Function mounted at /api/*.
 * The Hono app keeps the /api prefix, so the browser can use same-origin
 * requests without a separate backend URL or CORS configuration.
 */
export const onRequest: PagesFunction<Env> = async (context) => {
  return app.fetch(context.request, context.env);
};
