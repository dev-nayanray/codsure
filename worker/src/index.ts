import { Hono } from 'hono';
import { billing } from './routes/billing';
import { buyer } from './routes/buyer';
import { dashboard } from './routes/dashboard';
import { pluginApi } from './routes/plugin';
import { runCron } from './cron';
import { HttpError } from './orders';
import type { Env } from './types';

const app = new Hono<{ Bindings: Env }>();

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
  console.error(err);
  return c.json({ error: 'internal_error' }, 500);
});

app.get('/health', (c) => c.json({ ok: true, service: 'codsure' }));
app.route('/v1', pluginApi);
app.route('/c', buyer);
app.route('/api', dashboard);
app.route('/webhooks/billing', billing);
app.all('*', async (c) => (c.env.ASSETS ? c.env.ASSETS.fetch(c.req.raw) : c.json({ error: 'not_found' }, 404)));

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runCron(env).then((s) => console.log('cron', JSON.stringify(s))));
  },
} satisfies ExportedHandler<Env>;

export { app };
