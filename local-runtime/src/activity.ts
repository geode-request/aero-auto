import { db, boundUserId } from './session.js';

export type Category = 'agent' | 'workflow' | 'mcp' | 'system' | 'approval' | 'connection' | 'terminal' | 'file' | 'auth' | 'task' | 'chat' | 'schedule';
export type Level = 'debug' | 'info' | 'warn' | 'error';

/** Append to the audit log. Never throws: logging must not break execution. */
export async function logActivity(category: Category, event: string, message: string, data: Record<string, unknown> = {}, level: Level = 'info') {
  const prefix = `[${category}] ${event}`;
  if (level === 'error') console.error(prefix, message); else console.log(prefix, message);
  if (!boundUserId()) return;
  try {
    await db().from('activity_log').insert({ category, event, message: message.slice(0, 2000), data, level });
  } catch (e) {
    console.error('[activity] failed to write log', (e as Error).message);
  }
}

export async function notify(title: string, body = '', level: 'info' | 'success' | 'warn' | 'error' = 'info', link?: string) {
  if (!boundUserId()) return;
  try {
    await db().from('notifications').insert({ title, body: body.slice(0, 2000), level, link });
  } catch (e) {
    console.error('[notify] failed', (e as Error).message);
  }
}
