// Claude Messages API integration: streaming agent loop with client-side tools.
// A manual loop (not the beta Tool Runner) is used because each turn is persisted,
// streamed to the browser over SSE, and tool calls can pause for human approval.
import Anthropic from '@anthropic-ai/sdk';
import type { StreamEvent, Effort } from '@aero/shared';
import { DEFAULT_MODEL } from '@aero/shared';
import { throwIfAborted } from './control.js';
import { config } from './config.js';
import { claudeCodeVersion, claudeCodeComplete } from './claudecode.js';

let client: Anthropic | null = null;
export const NO_MODEL_MESSAGE = 'No Claude model is available to the runtime. Either use Aero from Claude Desktop / Claude Code through MCP (Settings → Connect Claude), install and sign in to Claude Code for AI workflow nodes, or set ANTHROPIC_API_KEY in local-runtime/.env.';

export function anthropic(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new Error(NO_MODEL_MESSAGE);
  }
  client ??= new Anthropic();
  return client;
}

/** Models that accept server-side refusal fallbacks (`fallbacks: "default"`). */
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2']);

export type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type ContentBlock = Anthropic.Beta.Messages.BetaContentBlock;

export interface ToolContext { signal: AbortSignal; emit: (e: StreamEvent) => void }
export interface ToolResult { output: string; is_error?: boolean }
export interface RuntimeTool {
  name: string;
  description: string;
  input_schema: { type: 'object'; properties?: Record<string, unknown>; required?: string[]; [k: string]: unknown };
  run: (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>;
}

export interface LoopOptions {
  model?: string;
  effort?: Effort;
  system?: string;
  messages: MessageParam[];
  tools?: RuntimeTool[];
  maxTurns?: number;
  maxTokens?: number;
  signal: AbortSignal;
  emit: (e: StreamEvent) => void;
  /** called with each message appended to the conversation (assistant turns and tool results) */
  onMessage?: (m: MessageParam, meta: { text: string; model?: string; usage?: { input_tokens: number; output_tokens: number }; stop_reason?: string | null }) => Promise<void>;
  /** checked between turns; resolves when the loop may continue (pause support) */
  gate?: () => Promise<void>;
}

export interface LoopResult {
  text: string;
  stop_reason: string | null;
  usage: { input_tokens: number; output_tokens: number };
  turns: number;
}

function validateInput(tool: RuntimeTool, input: unknown): string | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Tool input must be a JSON object';
  for (const key of tool.input_schema.required ?? []) {
    if (!(key in (input as Record<string, unknown>))) return `Missing required field "${key}"`;
  }
  return null;
}

export function textOf(content: ContentBlock[] | MessageParam['content']): string {
  if (typeof content === 'string') return content;
  return (content as Array<{ type: string; text?: string }>).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
}

export async function runLoop(o: LoopOptions): Promise<LoopResult> {
  const model = o.model || DEFAULT_MODEL;
  const tools = o.tools ?? [];
  const byName = new Map(tools.map((t) => [t.name, t]));
  const messages = o.messages;
  const usage = { input_tokens: 0, output_tokens: 0 };
  let finalText = '';
  let stop: string | null = null;
  const maxTurns = o.maxTurns ?? 12;

  for (let turn = 1; turn <= maxTurns; turn++) {
    throwIfAborted(o.signal);
    if (o.gate) await o.gate();
    o.emit({ type: 'turn', turn });

    const params: Anthropic.Beta.Messages.MessageCreateParamsStreaming = {
      model,
      max_tokens: o.maxTokens ?? 16000,
      messages,
      stream: true,
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: o.effort ?? 'medium' },
      ...(o.system ? { system: o.system } : {}),
      ...(tools.length ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema })) } : {}),
      ...(FALLBACK_MODELS.has(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
    } as Anthropic.Beta.Messages.MessageCreateParamsStreaming;

    const stream = anthropic().beta.messages.stream(params, { signal: o.signal });
    for await (const ev of stream) {
      if (ev.type === 'content_block_delta') {
        if (ev.delta.type === 'text_delta') o.emit({ type: 'text', text: ev.delta.text });
        else if (ev.delta.type === 'thinking_delta') o.emit({ type: 'thinking', text: ev.delta.thinking });
      }
    }
    const msg = await stream.finalMessage();
    usage.input_tokens += msg.usage.input_tokens;
    usage.output_tokens += msg.usage.output_tokens;
    o.emit({ type: 'usage', input_tokens: usage.input_tokens, output_tokens: usage.output_tokens });
    stop = msg.stop_reason;

    const assistant = { role: 'assistant', content: msg.content } as MessageParam;
    messages.push(assistant);
    const turnText = textOf(msg.content);
    if (turnText) finalText = turnText;
    await o.onMessage?.(assistant, { text: turnText, model: msg.model, usage: { input_tokens: msg.usage.input_tokens, output_tokens: msg.usage.output_tokens }, stop_reason: msg.stop_reason });

    if (msg.stop_reason === 'refusal') {
      o.emit({ type: 'error', message: 'Claude declined this request (refusal).' });
      break;
    }
    if (msg.stop_reason === 'pause_turn') continue;
    if (msg.stop_reason !== 'tool_use') break;

    const calls = msg.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use');
    // Execute in parallel; all results go back in ONE user message.
    const results = await Promise.all(calls.map(async (call) => {
      o.emit({ type: 'tool_call', id: call.id, name: call.name, input: call.input });
      const tool = byName.get(call.name);
      let res: ToolResult;
      if (!tool) res = { output: `Unknown tool: ${call.name}`, is_error: true };
      else {
        const invalid = validateInput(tool, call.input);
        if (invalid) res = { output: invalid, is_error: true };
        else {
          try { res = await tool.run(call.input as Record<string, unknown>, { signal: o.signal, emit: o.emit }); }
          catch (e) {
            if (o.signal.aborted) throw e;
            res = { output: `Tool error: ${(e as Error).message}`, is_error: true };
          }
        }
      }
      const output = res.output.length > 100_000 ? res.output.slice(0, 100_000) + '\n[truncated]' : res.output;
      o.emit({ type: 'tool_result', id: call.id, name: call.name, output: output.slice(0, 4000), is_error: Boolean(res.is_error) });
      return { type: 'tool_result' as const, tool_use_id: call.id, content: output, is_error: Boolean(res.is_error) };
    }));
    const toolMsg: MessageParam = { role: 'user', content: results };
    messages.push(toolMsg);
    await o.onMessage?.(toolMsg, { text: '' });
    if (turn === maxTurns) {
      o.emit({ type: 'error', message: `Stopped after reaching the turn limit (${maxTurns}).` });
      stop = 'max_turns';
    }
  }
  return { text: finalText, stop_reason: stop, usage, turns: messages.length };
}

/** One-shot completion used by workflow AI nodes. */
export async function complete(prompt: string, opts: { system?: string; model?: string; effort?: Effort; signal: AbortSignal; maxTokens?: number }): Promise<LoopResult> {
  if (!config.anthropicConfigured) {
    // No API key: fall back to the Claude Code CLI (signed in with the user's Claude plan).
    if (!(await claudeCodeVersion())) throw new Error(NO_MODEL_MESSAGE);
    const text = await claudeCodeComplete(prompt, opts);
    return { text, stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 0 }, turns: 1 };
  }
  const res = await runLoop({
    model: opts.model, system: opts.system, effort: opts.effort ?? 'low', maxTurns: 1, maxTokens: opts.maxTokens ?? 16000,
    messages: [{ role: 'user', content: prompt }], signal: opts.signal, emit: () => {},
  });
  if (res.stop_reason === 'refusal') throw new Error('Claude declined this request');
  return res;
}
