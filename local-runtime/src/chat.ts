// One Claude conversation turn, shared by the Command Center stream (/api/chat) and
// remote prompts sent from another device (remote.ts).
import type { StreamEvent } from '@aero/shared';
import { config } from './config.js';
import { db } from './session.js';
import { runLoop, textOf, type LoopResult, type MessageParam } from './claude.js';
import { buildTools } from './tools.js';
import * as agents from './agents.js';
import { claudeCodeVersion, runClaudeCode } from './claudecode.js';

export interface ChatTurnOptions {
  conversation_id: string;
  /** user content; omitted when the user message is already stored (remote prompts) */
  content?: MessageParam['content'];
  model?: string;
  effort?: string;
  use_tools?: boolean;
  agent_id?: string;
  saveUserMessage: boolean;
  /** existing task row to update; otherwise one is created */
  taskId?: string;
  signal: AbortSignal;
  emit: (e: StreamEvent) => void;
}

export async function chatTurn(o: ChatTurnOptions): Promise<LoopResult> {
  const { data: conv, error } = await db().from('conversations').select('*').eq('id', o.conversation_id).single();
  if (error || !conv) throw new Error('Conversation not found');
  const agent = o.agent_id || conv.agent_id ? await agents.getAgent(o.agent_id || conv.agent_id) : null;
  const useModel = o.model || agent?.model || conv.model;

  const { data: history } = await db().from('messages').select('role, content').eq('conversation_id', o.conversation_id).order('created_at');
  const messages: MessageParam[] = (history ?? []).map((m) => ({ role: m.role, content: m.content }));
  if (o.content !== undefined) {
    messages.push({ role: 'user', content: o.content } as MessageParam);
    if (o.saveUserMessage) {
      await db().from('messages').insert({ conversation_id: o.conversation_id, role: 'user', content: typeof o.content === 'string' ? [{ type: 'text', text: o.content }] : o.content, text: textOf(o.content) });
    }
  }
  const firstText = textOf(messages.filter((m) => m.role === 'user').at(-1)?.content ?? '');
  if ((history ?? []).length <= (o.content === undefined ? 1 : 0)) {
    await db().from('conversations').update({ title: firstText.slice(0, 60) || 'New conversation', model: useModel }).eq('id', o.conversation_id);
  }
  let taskId = o.taskId;
  if (!taskId) {
    const { data: task } = await db().from('tasks').insert({ name: `Chat: ${firstText.slice(0, 80)}`, kind: 'chat', status: 'running', conversation_id: o.conversation_id, agent_id: agent?.id ?? null, project_id: conv.project_id, started_at: new Date().toISOString() }).select('id').single();
    taskId = task?.id;
  }
  const setTask = (patch: Record<string, unknown>) => (taskId ? db().from('tasks').update(patch).eq('id', taskId).then(() => {}, () => {}) : Promise.resolve());

  let system = agent?.system_prompt || 'You are Claude, working inside AERO AUTO, an AI operations platform. Be direct and precise. Use tools when they help; tool calls that change things wait for the user\'s approval.';
  if (conv.project_id) {
    const { data: p } = await db().from('projects').select('name, instructions').eq('id', conv.project_id).single();
    if (p) system += `\n\nProject "${p.name}" instructions:\n${p.instructions}`;
  }

  try {
    let result: LoopResult;
    if (config.anthropicConfigured) {
      const tools = o.use_tools !== false ? await buildTools({
        serverIds: agent?.mcp_server_ids.length ? agent.mcp_server_ids : undefined,
        allowedTools: agent?.allowed_tools,
        permissions: agent?.permissions ?? { file_read: true, file_write: true, terminal: true, auto_approve_reads: true },
        source: { type: 'conversation', id: o.conversation_id },
      }) : [];
      result = await runLoop({
        model: useModel, effort: (o.effort || agent?.effort || 'medium') as never, system, messages, tools,
        maxTurns: agent?.max_turns ?? 15, maxTokens: agent?.max_output_tokens ?? 32000, signal: o.signal, emit: (e) => {
          o.emit(e);
          if (e.type === 'approval') void setTask({ status: 'waiting_approval' });
          if (e.type === 'tool_call') void setTask({ status: 'running' });
        },
        onMessage: async (m, meta) => {
          await db().from('messages').insert({ conversation_id: o.conversation_id, role: m.role, content: m.content, text: meta.text, model: meta.model, input_tokens: meta.usage?.input_tokens, output_tokens: meta.usage?.output_tokens, stop_reason: meta.stop_reason });
        },
      });
    } else {
      // No API key: run the turn through Claude Code (the user's Claude plan) with Aero's tools.
      if (!(await claudeCodeVersion())) {
        throw new Error('No Claude model available on this PC: install and sign in to Claude Code, or set ANTHROPIC_API_KEY in local-runtime/.env.');
      }
      const transcript = messages.slice(-20).map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${textOf(m.content)}`).join('\n\n');
      const prompt = `${system}\n\nYou can operate Aero Auto through the "aero" MCP tools. Writes and commands wait for the user's approval in the Aero app.\n\nConversation so far:\n\n${transcript}\n\nReply to the user's last message.`;
      const used: string[] = [];
      const text = await runClaudeCode(`chat-${taskId ?? o.conversation_id}`, prompt, undefined, (e) => {
        o.emit(e);
        if (e.type === 'tool_call') { used.push(e.name.replace(/^mcp__aero__/, '')); void setTask({ status: 'running' }); }
        if (e.type === 'tool_result' && /approve/i.test(e.output)) void setTask({ status: 'waiting_approval' });
      }, o.signal, { aeroTools: true });
      const body = used.length ? `${text}\n\n_Tools used: ${[...new Set(used)].join(', ')}_` : text;
      await db().from('messages').insert({ conversation_id: o.conversation_id, role: 'assistant', content: [{ type: 'text', text: body }], text: body, model: 'claude-code' });
      result = { text: body, stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 0 }, turns: 1 };
    }
    await db().from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', o.conversation_id);
    await setTask({ status: 'completed', result: { text: result.text.slice(0, 4000) }, input_tokens: result.usage.input_tokens, output_tokens: result.usage.output_tokens, finished_at: new Date().toISOString() });
    return result;
  } catch (e) {
    const msg = o.signal.aborted ? 'Cancelled' : (e as Error).message;
    await setTask({ status: o.signal.aborted ? 'cancelled' : 'failed', error: msg, finished_at: new Date().toISOString() });
    throw e;
  }
}
