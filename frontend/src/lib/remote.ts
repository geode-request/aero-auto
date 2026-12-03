// Queue work for the PC through Supabase when this device can't reach the runtime directly
// (e.g. a phone). The PC's runtime picks these up when remote control is on.
import { supabase } from './supabase';
import { rt } from './runtime';
import type { RuntimeStatus } from './hooks';

export async function queueWorkflowRun(workflowId: string, input: unknown): Promise<string> {
  const { data: wf, error } = await supabase.from('workflows').select('definition').eq('id', workflowId).single();
  if (error || !wf) throw new Error(error?.message ?? 'Workflow not found');
  const { data, error: e2 } = await supabase.from('workflow_runs')
    .insert({ workflow_id: workflowId, status: 'queued', trigger: 'remote', input: input ?? {}, definition_snapshot: wf.definition })
    .select('id').single();
  if (e2) throw new Error(e2.message);
  return data.id as string;
}

/** Start a workflow directly on this PC, or queue it for the PC from another device. */
export async function startWorkflow(id: string, input: unknown, runtime: RuntimeStatus): Promise<{ run_id: string; queued: boolean; message: string }> {
  if (runtime.mode === 'direct') {
    const r = await rt<{ run_id: string }>(`/api/workflows/${id}/run`, { body: { input } });
    return { run_id: r.run_id, queued: false, message: 'Run started' };
  }
  if (runtime.mode === 'remote') {
    const run_id = await queueWorkflowRun(id, input);
    return { run_id, queued: true, message: runtime.pc?.online ? 'Sent to your PC' : 'Queued: your PC will run it when it is back online' };
  }
  throw new Error(runtime.online ? 'Pair the runtime in Settings first.' : 'Your PC is offline, or remote control is off (set AERO_REMOTE_CONTROL=on on the PC).');
}
