import { Hono } from 'hono';
import { registerAuthRoutes } from './routes/auth.mjs';
import { registerProfileRoutes } from './routes/profile.mjs';
import { registerLearningRoutes } from './routes/learning.mjs';
import { registerLibraryRoutes } from './routes/library.mjs';
import { registerSyncRoutes } from './routes/sync.mjs';

/**
 * Build the Hono app with all routes registered. Exported so tests can hit it
 * directly via `app.fetch(new Request(...))` without the node-server wrapper.
 */
export function createApp() {
  const app = new Hono();

  // CORS — echo the request origin and permit credentials so the browser can
  // send the HttpOnly session cookie. Matches the legacy hand-rolled behavior.
  app.use('*', async (c, next) => {
    const origin = c.req.header('origin') ?? 'http://127.0.0.1:5173';
    c.header('Access-Control-Allow-Origin', origin);
    c.header('Access-Control-Allow-Credentials', 'true');
    c.header('Access-Control-Allow-Headers', 'Content-Type');
    c.header('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
    if (c.req.method === 'OPTIONS') {
      return c.body(null, 204);
    }
    await next();
  });

  app.get('/health', (c) => {
    const port = Number(process.env.AMAS_API_PORT ?? '8787');
    return c.json({ ok: true, mode: 'local-api', port });
  });

  registerAuthRoutes(app);
  registerProfileRoutes(app);
  registerLearningRoutes(app);
  registerLibraryRoutes(app);
  registerSyncRoutes(app);

  app.notFound((c) => {
    return c.json({ error: `Route not found: ${c.req.method} ${new URL(c.req.url).pathname}` }, 404);
  });

  app.onError((err, c) => {
    const message = err instanceof Error ? err.message : 'Unknown server error';
    return c.json({ error: message }, 500);
  });

  return app;
}
