import { describe, it, expect } from 'vitest';
import { renderTemplate, evaluateCondition, topologicalOrder, validateWorkflow, parseJsonLoose, getPath } from '../shared/src/engine';
import type { WorkflowDefinition } from '../shared/src/index';

const node = (id: string, type: string) => ({ id, position: { x: 0, y: 0 }, data: { type, label: id, config: {} } }) as WorkflowDefinition['nodes'][number];
const edge = (source: string, target: string) => ({ id: `${source}-${target}`, source, target }) as WorkflowDefinition['edges'][number];

describe('renderTemplate', () => {
  const ctx = { input: { name: 'Ada', tags: ['a', 'b'] }, previous: 'prev', nodes: { n1: { output: { score: 7 } } } };
  it('interpolates paths into strings', () => {
    expect(renderTemplate('Hi {{input.name}} / {{ previous }}', ctx)).toBe('Hi Ada / prev');
  });
  it('returns raw value for a whole-string placeholder', () => {
    expect(renderTemplate('{{input.tags}}', ctx)).toEqual(['a', 'b']);
    expect(renderTemplate('{{nodes.n1.output.score}}', ctx)).toBe(7);
  });
  it('stringifies objects when embedded and blanks missing paths', () => {
    expect(renderTemplate('x={{nodes.n1.output}}', ctx)).toContain('"score": 7');
    expect(renderTemplate('[{{missing.path}}]', ctx)).toBe('[]');
  });
  it('recurses into objects and arrays', () => {
    expect(renderTemplate({ a: ['{{input.name}}'], b: 3 }, ctx)).toEqual({ a: ['Ada'], b: 3 });
  });
  it('getPath parses JSON strings along the way', () => {
    expect(getPath({ s: '{"k":{"v":1}}' }, 's.k.v')).toBe(1);
  });
});

describe('evaluateCondition', () => {
  it.each([
    ['abc', 'equals', 'abc', true],
    ['abc', 'not_equals', 'abc', false],
    ['Hello World', 'contains', 'world', true],
    ['Hello', 'not_contains', 'x', true],
    ['10', 'greater_than', '9', true],
    ['2', 'less_than', '1', false],
    ['', 'is_empty', '', true],
    [[], 'is_empty', '', true],
    [{ a: 1 }, 'not_empty', '', true],
    ['order-123', 'matches_regex', '^order-\\d+$', true],
  ])('%j %s %j -> %s', (l, op, r, want) => {
    expect(evaluateCondition(l, op as string, r)).toBe(want);
  });
  it('rejects unknown operators and overlong regexes', () => {
    expect(() => evaluateCondition('a', 'nope', 'b')).toThrow(/Unknown operator/);
    expect(() => evaluateCondition('a', 'matches_regex', 'a'.repeat(201))).toThrow(/too long/);
  });
});

describe('topologicalOrder / validateWorkflow', () => {
  const def: WorkflowDefinition = {
    nodes: [node('t', 'trigger.manual'), node('a', 'ai.prompt'), node('b', 'logic.transform'), node('c', 'output.return')],
    edges: [edge('t', 'a'), edge('t', 'b'), edge('a', 'c'), edge('b', 'c')],
  };
  it('orders dependencies before dependents', () => {
    const order = topologicalOrder(def);
    expect(order[0]).toBe('t');
    expect(order.at(-1)).toBe('c');
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('c'));
  });
  it('detects cycles and dangling edges', () => {
    expect(() => topologicalOrder({ ...def, edges: [...def.edges, edge('c', 'a')] })).toThrow(/cycle/);
    expect(() => topologicalOrder({ ...def, edges: [edge('t', 'zzz')] })).toThrow(/missing node/);
  });
  it('validates triggers', () => {
    expect(validateWorkflow(def)).toEqual([]);
    expect(validateWorkflow({ nodes: [], edges: [] })).toContain('Workflow has no nodes');
    expect(validateWorkflow({ nodes: [node('a', 'ai.prompt')], edges: [] })).toContain('Add a trigger node');
    const bad = validateWorkflow({ nodes: [node('a', 'ai.prompt'), node('t', 'trigger.manual')], edges: [edge('a', 't')] });
    expect(bad.join()).toMatch(/cannot have incoming/);
  });
});

describe('parseJsonLoose', () => {
  it('parses plain and fenced JSON', () => {
    expect(parseJsonLoose('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonLoose('Here:\n```json\n{"b":[1,2]}\n```\nthanks')).toEqual({ b: [1, 2] });
    expect(parseJsonLoose({ already: true })).toEqual({ already: true });
  });
  it('throws on invalid JSON', () => {
    expect(() => parseJsonLoose('not json')).toThrow();
  });
});
