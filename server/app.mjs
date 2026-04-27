import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { registerAuthRoutes } from './routes/auth.mjs';
import { registerProfileRoutes } from './routes/profile.mjs';
import { registerLearningRoutes } from './routes/learning.mjs';
import { registerLibraryRoutes } from './routes/library.mjs';
import { registerSyncRoutes } from './routes/sync.mjs';
import { registerVoiceRoutes } from './routes/voice.mjs';
import { registerPrayerRoutes } from './routes/prayer.mjs';
import { registerPostsRoutes } from './routes/posts.mjs';

/**
 * Parse AMAS_API_ALLOWED_ORIGINS (comma-separated) into a clean list. Falls
 * back to the local dev origins so `npm run dev` + `npm run api` keeps working
 * with no extra configuration.
 */
export function resolveAllowedOrigins() {
  const raw = process.env.AMAS_API_ALLOWED_ORIGINS;
  if (!raw || !raw.trim()) {
    return ['http://127.0.0.1:4174', 'http://localhost:4174'];
  }
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

/**
 * Build the Hono app with all routes registered. Exported so tests can hit it
 * directly via `app.fetch(new Request(...))` without the node-server wrapper.
 */
export function createApp() {
  const app = new Hono();

  // CORS — allow only origins from AMAS_API_ALLOWED_ORIGINS (comma separated).
  // Defaults cover the local vite dev server. Credentials are permitted so the
  // browser can send the HttpOnly session cookie, but ONLY for allowed origins.
  const allowedOrigins = resolveAllowedOrigins();
  app.use(
    '*',
    cors({
      origin: (origin) => (allowedOrigins.includes(origin) ? origin : null),
      credentials: true,
      allowHeaders: ['Content-Type'],
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    }),
  );

  app.get('/health', (c) => {
    const port = Number(process.env.AMAS_API_PORT ?? '8787');
    return c.json({ ok: true, mode: 'local-api', port });
  });

  registerAuthRoutes(app);
  registerProfileRoutes(app);
  registerLearningRoutes(app);
  registerLibraryRoutes(app);
  registerSyncRoutes(app);
  registerVoiceRoutes(app);
  registerPrayerRoutes(app);
  registerPostsRoutes(app);

  app.notFound((c) => {
    return c.json({ error: `Route not found: ${c.req.method} ${new URL(c.req.url).pathname}` }, 404);
  });

  app.onError((err, c) => {
    const message = err instanceof Error ? err.message : 'Unknown server error';
    return c.json({ error: message }, 500);
  });

  return app;
}
