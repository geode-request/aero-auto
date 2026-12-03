#!/usr/bin/env node
// AERO Tools: a small, safe MCP server bundled with AERO AUTO (stdio transport).
// It has no file-system or shell access by design.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import crypto from 'node:crypto';

const server = new McpServer({ name: 'aero-tools', version: '0.1.0' });
const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });

server.registerTool('current_time', {
  title: 'Current time',
  description: 'Return the current date and time, optionally in an IANA time zone.',
  inputSchema: { timezone: z.string().optional().describe('IANA zone, e.g. Australia/Sydney') },
  annotations: { readOnlyHint: true },
}, async ({ timezone }) => {
  const now = new Date();
  const local = now.toLocaleString('en-AU', { timeZone: timezone || 'UTC', dateStyle: 'full', timeStyle: 'long' });
  return text(JSON.stringify({ iso: now.toISOString(), timezone: timezone || 'UTC', local }));
});

server.registerTool('text_stats', {
  title: 'Text statistics',
  description: 'Count characters, words, lines and estimate reading time for a text.',
  inputSchema: { text: z.string() },
  annotations: { readOnlyHint: true },
}, async ({ text: t }) => {
  const words = t.trim() ? t.trim().split(/\s+/).length : 0;
  return text(JSON.stringify({ characters: t.length, words, lines: t.split(/\r?\n/).length, reading_minutes: Math.ceil(words / 230) }));
});

server.registerTool('generate_uuid', {
  title: 'Generate UUIDs',
  description: 'Generate one or more random UUID v4 values.',
  inputSchema: { count: z.number().int().min(1).max(50).default(1) },
  annotations: { readOnlyHint: true },
}, async ({ count }) => text(Array.from({ length: count }, () => crypto.randomUUID()).join('\n')));

server.registerTool('json_query', {
  title: 'JSON query',
  description: 'Parse a JSON document and return the value at a dot path (e.g. "items.0.name").',
  inputSchema: { json: z.string(), path: z.string().default('') },
  annotations: { readOnlyHint: true },
}, async ({ json, path }) => {
  let cur: unknown = JSON.parse(json);
  for (const part of path.split('.').filter(Boolean)) cur = (cur as Record<string, unknown> | undefined)?.[part];
  return text(JSON.stringify(cur ?? null, null, 2));
});

server.registerResource('about', 'aero://about', { title: 'About AERO Tools', mimeType: 'text/plain' }, async (uri) => ({
  contents: [{ uri: uri.href, text: 'AERO Tools is a bundled example MCP server with safe, read-only utilities.' }],
}));

await server.connect(new StdioServerTransport());
console.error('[aero-tools] ready');
