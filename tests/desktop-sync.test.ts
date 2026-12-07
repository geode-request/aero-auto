import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aero-dsync-'));
process.env.AERO_DATA_DIR = path.join(tmp, 'data');
process.env.AERO_WORKSPACE_ROOTS = tmp;
vi.mock('../local-runtime/src/session', () => ({ db: () => { throw new Error('no db in tests'); }, boundUserId: () => null }));
vi.mock('../local-runtime/src/activity', () => ({ logActivity: vi.fn(async () => {}) }));

const line = (o: Record<string, unknown>) => JSON.stringify(o) + '\n';
const transcript = [
  line({ type: 'custom-title', customTitle: 'Fix the build', sessionId: 's' }),
  line({ type: 'user', uuid: 'u1', timestamp: '2026-12-01T10:00:00Z', cwd: 'C:/proj', message: { role: 'user', content: '<system-reminder>ignore me</system-reminder>Please fix the build' } }),
  line({ type: 'assistant', uuid: 'a1', timestamp: '2026-12-01T10:00:01Z', message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'hmm' }] } }),
  line({ type: 'assistant', uuid: 'a2', timestamp: '2026-12-01T10:00:02Z', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build' } }] } }),
  line({ type: 'user', uuid: 'r1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok', is_error: false }] } }),
  line({ type: 'assistant', uuid: 'a3', message: { role: 'assistant', content: [{ type: 'text', text: 'Fixed it.' }] } }),
  line({ type: 'user', uuid: 'side', isSidechain: true, message: { role: 'user', content: 'subagent stuff' } }),
  line({ type: 'api-request-blob', data: 'x'.repeat(5000) }),
].join('');

describe('desktop session sync parser', () => {
  it('turns a transcript into user and assistant messages with tool calls', async () => {
    const { createParser, readFrom } = await import('../local-runtime/src/desktopSync');
    const file = path.join(tmp, 's.jsonl');
    fs.writeFileSync(file, transcript);
    const p = createParser(null);
    const end = await readFrom(file, 0, p.feed);
    const { parsed, group } = p.finish();
    expect(end).toBe(Buffer.byteLength(transcript));
    expect(parsed.title).toBe('Fix the build');
    expect(parsed.cwd).toBe('C:/proj');
    expect(parsed.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(parsed.messages[0].text).toBe('Please fix the build');
    const a = parsed.messages[1];
    expect(a.external_id).toBe('a2');
    expect(a.content).toEqual([{ type: 'cc_tool', id: 't1', name: 'Bash', input: { command: 'npm run build' }, output: 'ok', is_error: false }, { type: 'text', text: 'Fixed it.' }]);
    expect(group?.externalId).toBe('a2'); // still open: later lines extend the same message
  });

  it('waits for a partial last line and continues the open message', async () => {
    const { createParser, readFrom } = await import('../local-runtime/src/desktopSync');
    const file = path.join(tmp, 'p.jsonl');
    const first = line({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'hi' } }) + line({ type: 'assistant', uuid: 'a1', message: { role: 'assistant', content: [{ type: 'text', text: 'Hel' }] } });
    const partial = '{"type":"assistant","uuid":"a2","message":{"role":"assistant","content":[{"type":"text","text":"lo"}]}}';
    fs.writeFileSync(file, first + partial);
    const p1 = createParser(null);
    const off = await readFrom(file, 0, p1.feed);
    const r1 = p1.finish();
    expect(off).toBe(Buffer.byteLength(first));
    fs.appendFileSync(file, '\n');
    const p2 = createParser(r1.group);
    await readFrom(file, off, p2.feed);
    const r2 = p2.finish();
    expect(r2.parsed.messages).toHaveLength(1);
    expect(r2.parsed.messages[0]).toMatchObject({ external_id: 'a1', text: 'Hel\nlo' });
  });

  it('keeps only the newest messages when asked (huge transcripts)', async () => {
    const { createParser } = await import('../local-runtime/src/desktopSync');
    const p = createParser(null, 3);
    for (let i = 0; i < 10; i++) p.feed({ type: 'user', uuid: `u${i}`, message: { role: 'user', content: `m${i}` } });
    expect(p.finish().parsed.messages.map((m) => m.text)).toEqual(['m7', 'm8', 'm9']);
  });
});

describe('userText', () => {
  it('drops app-injected messages and reminders but keeps typed text and slash commands', async () => {
    const { userText } = await import('../local-runtime/src/desktopSync');
    expect(userText('<task-notification>\n<task-id>x</task-id>\n</task-notification>')).toBe('');
    expect(userText('<system-reminder>a</system-reminder>hello')).toBe('hello');
    expect(userText('<command-name>/clear</command-name><command-args></command-args>')).toBe('/clear');
    expect(userText([{ type: 'image' }, { type: 'text', text: 'like this' }])).toBe('[image]\nlike this');
  });
});
