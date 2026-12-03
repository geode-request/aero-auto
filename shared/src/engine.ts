// Pure workflow-engine helpers (templating, conditions, graph analysis). Covered by tests/.
import type { WorkflowDefinition } from './index.js';

export function getPath(obj: unknown, path: string): unknown {
  if (!path) return obj;
  let cur: unknown = obj;
  for (const part of path.split('.').filter(Boolean)) {
    if (cur == null) return undefined;
    if (typeof cur === 'string') {
      try { cur = JSON.parse(cur); } catch { return undefined; }
    }
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function stringify(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  return JSON.stringify(v, null, 2);
}

/**
 * Render `{{ path }}` placeholders against a context. When the entire template is a
 * single placeholder the raw value is returned (keeps objects/arrays intact).
 */
export function renderTemplate(template: unknown, ctx: Record<string, unknown>): unknown {
  if (typeof template !== 'string') {
    if (Array.isArray(template)) return template.map((t) => renderTemplate(t, ctx));
    if (template && typeof template === 'object') {
      return Object.fromEntries(Object.entries(template).map(([k, v]) => [k, renderTemplate(v, ctx)]));
    }
    return template;
  }
  const whole = template.match(/^\s*\{\{\s*([\w.-]+)\s*\}\}\s*$/);
  if (whole) return getPath(ctx, whole[1]);
  return template.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, p: string) => stringify(getPath(ctx, p)));
}

export type Operator =
  | 'equals' | 'not_equals' | 'contains' | 'not_contains' | 'greater_than' | 'less_than'
  | 'is_empty' | 'not_empty' | 'matches_regex';

export function evaluateCondition(left: unknown, op: string, right: unknown): boolean {
  const l = stringify(left).trim();
  const r = stringify(right).trim();
  switch (op as Operator) {
    case 'equals': return l === r;
    case 'not_equals': return l !== r;
    case 'contains': return l.toLowerCase().includes(r.toLowerCase());
    case 'not_contains': return !l.toLowerCase().includes(r.toLowerCase());
    case 'greater_than': return Number(l) > Number(r);
    case 'less_than': return Number(l) < Number(r);
    case 'is_empty': return l === '' || l === '[]' || l === '{}';
    case 'not_empty': return !(l === '' || l === '[]' || l === '{}');
    case 'matches_regex': {
      if (r.length > 200) throw new Error('Regex too long');
      return new RegExp(r).test(l);
    }
    default: throw new Error(`Unknown operator: ${op}`);
  }
}

/** Kahn topological sort. Throws on cycles or dangling edges. */
export function topologicalOrder(def: WorkflowDefinition): string[] {
  const ids = new Set(def.nodes.map((n) => n.id));
  const indeg = new Map<string, number>([...ids].map((id) => [id, 0]));
  const out = new Map<string, string[]>([...ids].map((id) => [id, []]));
  for (const e of def.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) throw new Error(`Edge ${e.id} references a missing node`);
    out.get(e.source)!.push(e.target);
    indeg.set(e.target, indeg.get(e.target)! + 1);
  }
  const queue = [...ids].filter((id) => indeg.get(id) === 0);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const t of out.get(id)!) {
      indeg.set(t, indeg.get(t)! - 1);
      if (indeg.get(t) === 0) queue.push(t);
    }
  }
  if (order.length !== ids.size) throw new Error('Workflow contains a cycle; use the Loop node for repetition');
  return order;
}

export function validateWorkflow(def: WorkflowDefinition): string[] {
  const problems: string[] = [];
  if (!def.nodes.length) problems.push('Workflow has no nodes');
  const triggers = def.nodes.filter((n) => n.data.type.startsWith('trigger.'));
  if (!triggers.length) problems.push('Add a trigger node');
  try { topologicalOrder(def); } catch (e) { problems.push((e as Error).message); }
  for (const t of triggers) {
    if (def.edges.some((e) => e.target === t.id)) problems.push(`Trigger "${t.data.label}" cannot have incoming connections`);
  }
  return problems;
}

/** Extract JSON from raw text or a ```json fenced block. */
export function parseJsonLoose(text: unknown): unknown {
  if (typeof text !== 'string') return text;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced ? fenced[1] : text).trim();
  return JSON.parse(candidate);
}
