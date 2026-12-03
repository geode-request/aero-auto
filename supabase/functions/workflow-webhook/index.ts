// Aero Auto — workflow webhook trigger.
//
// POST https://<project>.supabase.co/functions/v1/workflow-webhook?workflow=<workflow_id>
// Header: x-aero-webhook-secret: <workflows.webhook_secret>
// Body:   any JSON (becomes the run input)
//
// Validates the per-workflow secret, then inserts a queued workflow_run.
// The user's paired local runtime polls for queued runs and executes them.
// The service-role key is available only inside this function (Supabase sets it);
// it is never shipped to the browser or the local runtime.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const MAX_BODY = 256 * 1024;
const MAX_RUNS_PER_MINUTE = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const url = new URL(req.url);
  const workflowId = url.searchParams.get('workflow') ?? url.pathname.split('/').filter(Boolean).pop() ?? '';
  if (!UUID.test(workflowId)) return json(404, { error: 'unknown workflow' });
  const secret = req.headers.get('x-aero-webhook-secret') ?? '';
  if (!secret) return json(401, { error: 'missing x-aero-webhook-secret' });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: 'body too large' });
  let input: unknown = {};
  if (raw.trim()) {
    try { input = JSON.parse(raw); } catch { input = { body: raw }; }
  }
  if (typeof input !== 'object' || input === null || Array.isArray(input)) input = { body: input };

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: wf } = await db.from('workflows').select('id, user_id, name, definition, enabled, webhook_secret').eq('id', workflowId).maybeSingle();
  // Same response for unknown workflow and wrong secret, so IDs can't be probed.
  if (!wf || !safeEqual(secret, wf.webhook_secret)) return json(401, { error: 'invalid workflow or secret' });
  if (!wf.enabled) return json(409, { error: 'workflow disabled' });
  const nodes = (wf.definition?.nodes ?? []) as { data?: { type?: string } }[];
  if (!nodes.some((n) => n.data?.type === 'trigger.webhook')) return json(409, { error: 'workflow has no webhook trigger node' });

  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await db.from('workflow_runs').select('id', { count: 'exact', head: true }).eq('workflow_id', wf.id).eq('trigger', 'webhook').gte('created_at', since);
  if ((count ?? 0) >= MAX_RUNS_PER_MINUTE) return json(429, { error: 'rate limit: 30 webhook runs per minute' });

  const { data: run, error } = await db.from('workflow_runs').insert({
    user_id: wf.user_id, workflow_id: wf.id, status: 'queued', trigger: 'webhook', input, definition_snapshot: wf.definition,
  }).select('id').single();
  if (error) return json(500, { error: 'could not queue run' });
  await db.from('activity_log').insert({
    user_id: wf.user_id, category: 'workflow', event: 'webhook_received', message: `Webhook queued a run of "${wf.name}"`,
    data: { workflow_id: wf.id, run_id: run.id, bytes: raw.length },
  });
  return json(202, { run_id: run.id, status: 'queued', note: 'Executed by the paired local runtime when it is online.' });
});
