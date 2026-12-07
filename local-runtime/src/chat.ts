// One Claude conversation turn, shared by the Command Center stream (/api/chat) and
// remote prompts sent from another device (remote.ts).
import type { StreamEvent } from '@aero/shared';
import { config } from './config.js';
import { db } from './session.js';
import { runLoop, textOf, type LoopResult, type MessageParam } from './claude.js';
import { buildTools } from './tools.js';
import * as agents from './agents.js';
import crypto from 'node:crypto';
import { chatDir, claudeCodeVersion, runClaudeCode } from './claudecode.js';
import { resolveSafe } from './workspace.js';
import { skipAppended, syncSessionNow } from './desktopSync.js';

const DEFAULT_SYSTEM = 'You are Claude, working inside AERO AUTO, an AI operations platform. Be direct and precise. Use tools when they help; tool calls that change things wait for the user\'s approval.';

/** Blocks that only Aero understands (Claude Code tool calls); never sent to the API. */
const API_BLOCK = new Set(['text', 'image', 'document', 'tool_use', 'tool_result', 'thinking', 'redacted_thinking']);

export interface ChatTurnOptions {
  conversation_id: string;
  /** user content; omitted when the user message is already stored (remote prompts) */
  content?: MessageParam['content'];
  model?: string;
  effort?: string;
  use_tools?: boolean;
  agent_id?: string;
  /** override the conversation's engine */
  engine?: 'claude_code' | 'chat';
  /** folder for a new Claude Code session (must be inside a workspace root) */
  cwd?: string;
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
  const messages: MessageParam[] = (history ?? []).map((m) => ({
    role: m.role,
    content: Array.isArray(m.content) ? (m.content as { type: string }[]).filter((b) => API_BLOCK.has(b.type)) : m.content,
  }));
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

  let system = agent?.system_prompt || DEFAULT_SYSTEM;
  if (conv.project_id) {
    const { data: p } = await db().from('projects').select('name, instructions').eq('id', conv.project_id).single();
    if (p) system += `\n\nProject "${p.name}" instructions:\n${p.instructions}`;
  }

  try {
    let result: LoopResult;
    // Sessions synced from Claude Desktop are always continued as Claude Code sessions.
    const engine = conv.source === 'desktop' ? 'claude_code' : o.engine ?? (conv.engine as 'claude_code' | 'chat' | undefined) ?? 'claude_code';
    // Normal chat goes to the Claude API when a key is set; otherwise through Claude Code
    // with every tool switched off (your Claude plan, no key needed).
    if (engine === 'chat' && config.anthropicConfigured) {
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
      result = await claudeCodeTurn(o, conv, { system, firstText, taskId, setTask, model: o.model || agent?.model || undefined, transcript: messages, plain: engine === 'chat' });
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

interface CcContext {
  system: string; firstText: string; taskId?: string; model?: string; transcript: MessageParam[];
  /** plain conversation: no tools, Claude's own persona */
  plain?: boolean;
  setTask: (patch: Record<string, unknown>) => PromiseLike<void>;
}

/** Prompt for a new session that continues a conversation started without one. */
function withHistory(transcript: MessageParam[], text: string): string {
  const earlier = transcript.slice(0, -1);
  if (!earlier.length) return text;
  const lines = earlier.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${textOf(m.content)}`).join('\n\n');
  return `Earlier in this conversation:\n\n${lines}\n\nNew message:\n${text}`;
}

/**
 * Run the turn as a real Claude Code CLI session on this PC. Each conversation keeps one
 * session (conversations.claude_session_id), resumed on every message, in a fixed folder.
 * Claude Code's own tools work as usual; anything that needs permission (edits, commands)
 * becomes an approval in the Aero app.
 */
async function claudeCodeTurn(o: ChatTurnOptions, conv: Record<string, unknown>, c: CcContext): Promise<LoopResult> {
  if (!(await claudeCodeVersion())) {
    throw new Error('Claude Code is not installed on this PC. Install it (npm install -g @anthropic-ai/claude-code), run "claude" once to sign in, then try again.');
  }
  if (conv.source === 'desktop') return continueDesktopSession(o, conv, c);
  const chatFolder = chatDir();
  const savedCwd = conv.claude_cwd as string | null;
  const cwd = c.plain ? chatFolder : resolveSafe((savedCwd && savedCwd !== chatFolder ? savedCwd : null) || o.cwd || config.workspaceRoots[0]);
  // A session belongs to one folder and mode; after switching modes, start a new one (with history).
  let sessionId = savedCwd === cwd ? (conv.claude_session_id as string | null) : null;
  const newSession = async () => {
    const id = crypto.randomUUID();
    await db().from('conversations').update({ claude_session_id: id, claude_cwd: cwd }).eq('id', o.conversation_id);
    return id;
  };
  const system = c.plain
    ? (c.system === DEFAULT_SYSTEM ? 'You are Claude, a helpful AI assistant made by Anthropic. Chat naturally and helpfully, and use Markdown when it helps.' : c.system)
    : `${c.system}\n\nYou are running as a Claude Code session started from Aero Auto (the user may be on their phone). Edits, commands and other actions that need permission are sent to the user as approvals in the Aero app; if one is rejected, don't retry it, explain instead. The "aero" MCP tools manage the user's workflows, schedules and agents.`;

  const blocks: Record<string, unknown>[] = [];
  const emit = (e: StreamEvent) => {
    o.emit(e);
    if (e.type === 'text') {
      const last = blocks.at(-1);
      if (last?.type === 'text') last.text = String(last.text) + e.text; else blocks.push({ type: 'text', text: e.text });
    } else if (e.type === 'tool_call') {
      blocks.push({ type: 'cc_tool', id: e.id, name: e.name.replace(/^mcp__aero__/, 'aero.'), input: e.input });
      void c.setTask({ status: 'running' });
    } else if (e.type === 'tool_result') {
      const b = blocks.find((x) => x.type === 'cc_tool' && x.id === e.id);
      if (b) { b.output = e.output; b.is_error = e.is_error; }
    }
  };
  const run = (id: string, resume: boolean, prompt: string) => runClaudeCode(`chat-${c.taskId ?? o.conversation_id}`, prompt, cwd, emit, o.signal, {
    taskId: c.taskId, sessionId: id, resume, model: c.model && c.model !== 'claude-code' ? c.model : undefined,
    ...(c.plain ? { noTools: true, systemPrompt: system } : { aeroTools: true, permissionPrompt: true, appendSystemPrompt: system }),
  });

  let final: string;
  if (!sessionId) {
    sessionId = await newSession();
    final = await run(sessionId, false, withHistory(c.transcript, c.firstText));
  } else {
    try {
      final = await run(sessionId, true, c.firstText);
    } catch (e) {
      // The session is gone on this PC (deleted, or another PC): start a new one with the history.
      if (o.signal.aborted || !/no conversation found|session.*not found/i.test((e as Error).message)) throw e;
      blocks.length = 0;
      sessionId = await newSession();
      final = await run(sessionId, false, withHistory(c.transcript, c.firstText));
    }
  }
  // Make sure the final answer is kept (the streamed text usually already contains it).
  const streamed = blocks.filter((b) => b.type === 'text').map((b) => String(b.text)).join('');
  if (final && !streamed.includes(final.trim())) blocks.push({ type: 'text', text: final });
  if (!blocks.length) blocks.push({ type: 'text', text: '(no output)' });
  const text = blocks.filter((b) => b.type === 'text').map((b) => String(b.text)).join('').trim();
  await db().from('messages').insert({ conversation_id: o.conversation_id, role: 'assistant', content: blocks, text, model: 'claude-code' });
  return { text: final || text, stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 0 }, turns: 1 };
}

/**
 * Continue a session that was started in Claude Desktop (or the CLI) on this PC: resume the
 * same session id in its own folder, so the desktop transcript gets the new messages too.
 * Edits and commands still go through Aero approvals.
 */
async function continueDesktopSession(o: ChatTurnOptions, conv: Record<string, unknown>, c: CcContext): Promise<LoopResult> {
  const sessionId = conv.claude_session_id as string;
  const cwd = conv.claude_cwd as string | null;
  if (!config.syncClaudeSessions) throw new Error('Claude Code session sync is turned off on your PC (AERO_SYNC_CLAUDE_SESSIONS).');
  if (!sessionId || !cwd) throw new Error('This synced session has no folder recorded, so it cannot be continued from here.');
  await syncSessionNow(sessionId); // import anything new from the desktop first
  const blocks: Record<string, unknown>[] = [];
  const emit = (e: StreamEvent) => {
    o.emit(e);
    if (e.type === 'text') {
      const last = blocks.at(-1);
      if (last?.type === 'text') last.text = String(last.text) + e.text; else blocks.push({ type: 'text', text: e.text });
    } else if (e.type === 'tool_call') {
      blocks.push({ type: 'cc_tool', id: e.id, name: e.name.replace(/^mcp__(.+?)__/, '$1.'), input: e.input });
      void c.setTask({ status: 'running' });
    } else if (e.type === 'tool_result') {
      const b = blocks.find((x) => x.type === 'cc_tool' && x.id === e.id);
      if (b) { b.output = e.output; b.is_error = e.is_error; }
    }
  };
  let final: string;
  try {
    final = await runClaudeCode(`chat-${c.taskId ?? o.conversation_id}`, c.firstText, cwd, emit, o.signal, {
      taskId: c.taskId, sessionId, resume: true, sessionFolder: true, aeroTools: true, permissionPrompt: true,
      appendSystemPrompt: 'This message was sent from Aero Auto (the user may be on their phone). Edits, commands and other actions that need permission are sent to the user as approvals in the Aero app; if one is rejected, explain instead of retrying.',
    });
  } finally {
    // This run wrote to the transcript; we save its messages ourselves below.
    skipAppended(sessionId);
  }
  const streamed = blocks.filter((b) => b.type === 'text').map((b) => String(b.text)).join('');
  if (final && !streamed.includes(final.trim())) blocks.push({ type: 'text', text: final });
  if (!blocks.length) blocks.push({ type: 'text', text: '(no output)' });
  const text = blocks.filter((b) => b.type === 'text').map((b) => String(b.text)).join('').trim();
  await db().from('messages').insert({ conversation_id: o.conversation_id, role: 'assistant', content: blocks, text, model: 'claude-code' });
  return { text: final || text, stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 0 }, turns: 1 };
}
