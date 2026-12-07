// Shared types and catalogs used by the frontend and the local runtime.

export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: 'Default - most capable Opus' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: 'Fast everyday work' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'Cheapest, lowest latency' },
  { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', note: 'Most capable, premium price' },
] as const;
export const DEFAULT_MODEL = 'claude-opus-5-5';
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

export const TASK_STATUSES = ['pending', 'running', 'waiting_approval', 'completed', 'failed', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const RUN_STATUSES = ['queued', 'running', 'paused', 'waiting_approval', 'completed', 'failed', 'cancelled', 'interrupted'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export type StepStatus = 'pending' | 'running' | 'waiting_approval' | 'completed' | 'failed' | 'skipped' | 'cancelled';

// ---------------------------------------------------------------------------
// Workflow definition
// ---------------------------------------------------------------------------
export interface WorkflowNodeData {
  type: NodeType;
  label: string;
  config: Record<string, unknown>;
  retries?: number;
  timeoutSeconds?: number;
}
export interface WorkflowNode {
  id: string;
  type?: string; // React Flow renderer key, always 'aero'
  position: { x: number; y: number };
  data: WorkflowNodeData;
}
export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}
export interface WorkflowDefinition {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export type NodeCategory = 'trigger' | 'ai' | 'mcp' | 'logic' | 'data' | 'output';

export interface ConfigField {
  key: string;
  label: string;
  kind: 'text' | 'textarea' | 'number' | 'select' | 'json' | 'agent' | 'mcp_server' | 'mcp_tool' | 'boolean';
  options?: string[];
  /** display names for select options (value -> label) */
  optionLabels?: Record<string, string>;
  placeholder?: string;
  help?: string;
  default?: unknown;
}

export interface NodeSpec {
  type: string;
  category: NodeCategory;
  label: string;
  description: string;
  icon: string; // lucide icon name
  fields: ConfigField[];
  /** output handles; default single 'out' */
  outputs?: string[];
  /** if true the node performs a side effect that requires approval */
  sensitive?: boolean;
}

const promptField: ConfigField = {
  key: 'prompt', label: 'Prompt', kind: 'textarea',
  placeholder: 'Use {{input.text}} or {{nodes.<id>.output}} to reference data',
};
const modelField: ConfigField = { key: 'model', label: 'Model', kind: 'select', options: MODELS.map((m) => m.id), default: DEFAULT_MODEL };

export const NODE_SPECS = [
  // Triggers
  { type: 'trigger.manual', category: 'trigger', label: 'Manual trigger', description: 'Start the workflow by hand with optional JSON input.', icon: 'MousePointerClick', fields: [{ key: 'sample_input', label: 'Default input (JSON)', kind: 'json', default: {} }] },
  { type: 'trigger.schedule', category: 'trigger', label: 'Scheduled', description: 'Runs from a schedule in Scheduled Tasks.', icon: 'CalendarClock', fields: [] },
  { type: 'trigger.webhook', category: 'trigger', label: 'Webhook', description: 'Runs when the workflow-webhook edge function is called with this workflow\'s secret.', icon: 'Webhook', fields: [] },
  { type: 'trigger.file_created', category: 'trigger', label: 'File created', description: 'Runs when a file is created in an authorized folder.', icon: 'FilePlus', fields: [{ key: 'path', label: 'Folder (inside a workspace root)', kind: 'text' }, { key: 'pattern', label: 'Name contains', kind: 'text' }] },
  { type: 'trigger.file_modified', category: 'trigger', label: 'File modified', description: 'Runs when a file changes in an authorized folder.', icon: 'FilePen', fields: [{ key: 'path', label: 'Folder (inside a workspace root)', kind: 'text' }, { key: 'pattern', label: 'Name contains', kind: 'text' }] },
  // AI
  { type: 'ai.prompt', category: 'ai', label: 'Claude prompt', description: 'Send a prompt to Claude and return the text.', icon: 'Sparkles', fields: [promptField, { key: 'system', label: 'System prompt', kind: 'textarea' }, modelField] },
  { type: 'ai.analyze', category: 'ai', label: 'AI analysis', description: 'Analyze input data and return findings.', icon: 'ScanSearch', fields: [{ key: 'data', label: 'Data', kind: 'textarea', default: '{{previous}}' }, { key: 'goal', label: 'What to analyze', kind: 'text' }, modelField] },
  { type: 'ai.summarize', category: 'ai', label: 'Summarize', description: 'Summarize text.', icon: 'AlignLeft', fields: [{ key: 'text', label: 'Text', kind: 'textarea', default: '{{previous}}' }, { key: 'length', label: 'Length', kind: 'select', options: ['short', 'medium', 'long'], default: 'short' }, modelField] },
  { type: 'ai.classify', category: 'ai', label: 'Classify', description: 'Classify text into one of the given categories. Each category becomes an output handle.', icon: 'Tags', fields: [{ key: 'text', label: 'Text', kind: 'textarea', default: '{{previous}}' }, { key: 'categories', label: 'Categories (comma separated)', kind: 'text' }, modelField] },
  { type: 'ai.claude_code', category: 'ai', label: 'Claude Code task', description: 'Have Claude Code do a task in a folder on your PC (edit files, run commands). Edits and commands wait for your approval.', icon: 'TerminalSquare', fields: [
    { key: 'engine', label: 'Run with', kind: 'select', options: ['claude_code', 'claude_desktop'], default: 'claude_code',
      optionLabels: { claude_code: 'Claude Code (in the background)', claude_desktop: 'Claude Code Desktop (open it in Claude Desktop)' },
      help: 'Claude Code runs quietly and returns the result. Claude Code Desktop saves it as a normal session you can open and continue in the Code tab of Claude Desktop and in Aero Conversations.' },
    { key: 'task', label: 'Task', kind: 'textarea', default: '{{previous}}', placeholder: 'What should Claude Code do?' },
    { key: 'folder', label: 'Folder (inside a folder Aero can use)', kind: 'text', placeholder: 'Leave empty for the main Aero folder' },
    { key: 'model', label: 'Model', kind: 'select', options: ['default', ...MODELS.map((m) => m.id)], default: 'default', optionLabels: { default: 'Your Claude Code default' } },
  ] },
  { type: 'ai.agent', category: 'ai', label: 'Run agent', description: 'Run an Agent Studio agent on a task.', icon: 'Bot', fields: [{ key: 'agent_id', label: 'Agent', kind: 'agent' }, promptField] },
  { type: 'ai.delegate', category: 'ai', label: 'Delegate to agent', description: 'Hand a sub-task to another agent and wait for its result.', icon: 'Share2', fields: [{ key: 'agent_id', label: 'Agent', kind: 'agent' }, { key: 'task', label: 'Task', kind: 'textarea' }] },
  // MCP
  { type: 'mcp.tool', category: 'mcp', label: 'MCP tool', description: 'Call a tool on a connected MCP server.', icon: 'Wrench', sensitive: true, fields: [{ key: 'server_id', label: 'Server', kind: 'mcp_server' }, { key: 'tool', label: 'Tool', kind: 'mcp_tool' }, { key: 'arguments', label: 'Arguments (JSON, templated)', kind: 'json', default: {} }] },
  { type: 'mcp.resource', category: 'mcp', label: 'Read resource', description: 'Read a resource from an MCP server.', icon: 'FileSearch', fields: [{ key: 'server_id', label: 'Server', kind: 'mcp_server' }, { key: 'uri', label: 'Resource URI', kind: 'text' }] },
  { type: 'mcp.list', category: 'mcp', label: 'List capabilities', description: 'List the tools and resources of an MCP server.', icon: 'List', fields: [{ key: 'server_id', label: 'Server', kind: 'mcp_server' }] },
  // Logic
  { type: 'logic.if', category: 'logic', label: 'If / else', description: 'Compare two values and branch.', icon: 'GitBranch', outputs: ['true', 'false'], fields: [{ key: 'left', label: 'Left', kind: 'text', default: '{{previous}}' }, { key: 'operator', label: 'Operator', kind: 'select', options: ['equals', 'not_equals', 'contains', 'not_contains', 'greater_than', 'less_than', 'is_empty', 'not_empty', 'matches_regex'], default: 'equals' }, { key: 'right', label: 'Right', kind: 'text' }] },
  { type: 'logic.condition', category: 'logic', label: 'Condition gate', description: 'Continue only when the condition holds.', icon: 'Filter', fields: [{ key: 'left', label: 'Left', kind: 'text', default: '{{previous}}' }, { key: 'operator', label: 'Operator', kind: 'select', options: ['equals', 'not_equals', 'contains', 'not_contains', 'greater_than', 'less_than', 'is_empty', 'not_empty', 'matches_regex'], default: 'not_empty' }, { key: 'right', label: 'Right', kind: 'text' }] },
  { type: 'logic.switch', category: 'logic', label: 'Switch', description: 'Route by value. Each case becomes an output handle, plus "default".', icon: 'Split', fields: [{ key: 'value', label: 'Value', kind: 'text', default: '{{previous}}' }, { key: 'cases', label: 'Cases (comma separated)', kind: 'text' }] },
  { type: 'logic.loop', category: 'logic', label: 'Loop (limited)', description: 'Apply a template to each item of a list, up to a limit.', icon: 'Repeat', fields: [{ key: 'items', label: 'Items (JSON array or template)', kind: 'text', default: '{{previous}}' }, { key: 'template', label: 'Per-item template ({{item}}, {{index}})', kind: 'textarea', default: '{{item}}' }, { key: 'use_claude', label: 'Send each result to Claude', kind: 'boolean', default: false }, { key: 'max_iterations', label: 'Max iterations', kind: 'number', default: 25 }] },
  { type: 'logic.delay', category: 'logic', label: 'Delay', description: 'Wait before continuing.', icon: 'Timer', fields: [{ key: 'seconds', label: 'Seconds', kind: 'number', default: 5 }] },
  { type: 'logic.transform', category: 'logic', label: 'Transform', description: 'Build a new value from a template; JSON is parsed when valid.', icon: 'Shuffle', fields: [{ key: 'template', label: 'Template', kind: 'textarea', default: '{{previous}}' }, { key: 'path', label: 'Pick path (e.g. data.items.0)', kind: 'text' }] },
  // Data
  { type: 'data.read_file', category: 'data', label: 'Read file', description: 'Read a file inside an authorized workspace.', icon: 'FileText', fields: [{ key: 'path', label: 'Path', kind: 'text' }] },
  { type: 'data.write_file', category: 'data', label: 'Write file', description: 'Write a file inside an authorized workspace (approval required).', icon: 'FileOutput', sensitive: true, fields: [{ key: 'path', label: 'Path', kind: 'text' }, { key: 'content', label: 'Content', kind: 'textarea', default: '{{previous}}' }, { key: 'mode', label: 'Mode', kind: 'select', options: ['overwrite', 'append'], default: 'overwrite' }] },
  { type: 'data.create_document', category: 'data', label: 'Create document', description: 'Save a Markdown document to the project file store.', icon: 'FileType', fields: [{ key: 'title', label: 'Title', kind: 'text' }, { key: 'content', label: 'Content', kind: 'textarea', default: '{{previous}}' }] },
  { type: 'data.parse_json', category: 'data', label: 'Parse JSON', description: 'Parse JSON text (also extracts JSON from code fences).', icon: 'Braces', fields: [{ key: 'text', label: 'Text', kind: 'textarea', default: '{{previous}}' }] },
  { type: 'data.database', category: 'data', label: 'Database', description: 'Select or insert rows in your own AERO tables (RLS enforced).', icon: 'Database', fields: [{ key: 'operation', label: 'Operation', kind: 'select', options: ['select', 'insert'], default: 'select' }, { key: 'table', label: 'Table', kind: 'select', options: ['tasks', 'notifications', 'projects', 'agents', 'workflows', 'workflow_runs', 'activity_log'], default: 'tasks' }, { key: 'filter', label: 'Filter (JSON equality) / row (JSON)', kind: 'json', default: {} }, { key: 'limit', label: 'Limit', kind: 'number', default: 20 }] },
  // Output
  { type: 'output.save_result', category: 'output', label: 'Save result', description: 'Store a value under a key in the run output.', icon: 'Save', fields: [{ key: 'key', label: 'Key', kind: 'text', default: 'result' }, { key: 'value', label: 'Value', kind: 'textarea', default: '{{previous}}' }] },
  { type: 'output.report', category: 'output', label: 'Generate report', description: 'Ask Claude to write a Markdown report and save it as a document.', icon: 'FileBarChart', fields: [{ key: 'title', label: 'Title', kind: 'text' }, { key: 'data', label: 'Data', kind: 'textarea', default: '{{previous}}' }, modelField] },
  { type: 'output.notify', category: 'output', label: 'Send notification', description: 'Create an in-app notification.', icon: 'Bell', fields: [{ key: 'title', label: 'Title', kind: 'text' }, { key: 'body', label: 'Body', kind: 'textarea', default: '{{previous}}' }, { key: 'level', label: 'Level', kind: 'select', options: ['info', 'success', 'warn', 'error'], default: 'info' }] },
  { type: 'output.return', category: 'output', label: 'Return output', description: 'Set the final output of the run.', icon: 'CornerDownRight', fields: [{ key: 'value', label: 'Value', kind: 'textarea', default: '{{previous}}' }] },
] as const satisfies readonly NodeSpec[];

export type NodeType = (typeof NODE_SPECS)[number]['type'];
export const NODE_SPEC_BY_TYPE: Record<string, NodeSpec> = Object.fromEntries(NODE_SPECS.map((s) => [s.type, s as NodeSpec]));

/** Output handles of a node, given its config (classify/switch are dynamic). */
export function nodeOutputs(type: string, config: Record<string, unknown>): string[] {
  if (type === 'ai.classify') return splitList(config.categories);
  if (type === 'logic.switch') return [...splitList(config.cases), 'default'];
  return NODE_SPEC_BY_TYPE[type]?.outputs ? [...NODE_SPEC_BY_TYPE[type].outputs!] : ['out'];
}

export function splitList(v: unknown): string[] {
  return String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------
export interface AgentPermissions {
  file_read: boolean;
  file_write: boolean;
  terminal: boolean;
  auto_approve_reads: boolean;
}

export const AGENT_TEMPLATES = [
  { template: 'research', name: 'Research Agent', icon: 'search', role: 'Researcher', description: 'Investigates questions, gathers sources through connected tools, and writes cited summaries.', system_prompt: 'You are a meticulous research agent. Break questions into sub-questions, use the tools available to gather evidence, distinguish facts from inferences, and finish with a concise summary that lists your sources.', effort: 'high', permissions: { file_read: true, file_write: false, terminal: false, auto_approve_reads: true } },
  { template: 'coding', name: 'Coding Agent', icon: 'code', role: 'Software engineer', description: 'Reads and edits code inside authorized workspaces and runs approved commands.', system_prompt: 'You are a careful senior software engineer. Read the relevant files before changing anything, keep changes minimal and focused, explain what you changed, and run tests when a command tool is available. Never run destructive commands.', effort: 'high', permissions: { file_read: true, file_write: true, terminal: true, auto_approve_reads: true } },
  { template: 'writing', name: 'Writing Agent', icon: 'pen-line', role: 'Writer & editor', description: 'Drafts, edits and restructures documents in a clear house style.', system_prompt: 'You are a skilled writer and editor. Write clearly and concretely, match the requested tone, and prefer short paragraphs. When editing, preserve the author\'s meaning.', effort: 'medium', permissions: { file_read: true, file_write: true, terminal: false, auto_approve_reads: true } },
  { template: 'pm', name: 'Project Manager', icon: 'kanban', role: 'Project manager', description: 'Plans work, breaks goals into tasks and delegates to other agents.', system_prompt: 'You are a pragmatic project manager. Turn goals into small, verifiable tasks, delegate to the specialist agents you are allowed to use, track results, and report status plainly including risks and blockers.', effort: 'medium', permissions: { file_read: true, file_write: false, terminal: false, auto_approve_reads: true } },
  { template: 'data', name: 'Data Analyst', icon: 'chart-line', role: 'Data analyst', description: 'Explores data files, computes statistics and explains findings.', system_prompt: 'You are a rigorous data analyst. Inspect the data before drawing conclusions, show the numbers behind each claim, state assumptions, and flag data-quality issues.', effort: 'high', permissions: { file_read: true, file_write: false, terminal: false, auto_approve_reads: true } },
  { template: 'automation', name: 'Automation Agent', icon: 'workflow', role: 'Automation engineer', description: 'Uses MCP tools and commands to carry out operational tasks step by step.', system_prompt: 'You are an automation engineer. Execute operational tasks step by step with the tools you have, verify each step\'s result before continuing, and stop to explain when something unexpected happens.', effort: 'medium', permissions: { file_read: true, file_write: true, terminal: true, auto_approve_reads: true } },
] as const;

// ---------------------------------------------------------------------------
// Runtime stream events (SSE)
// ---------------------------------------------------------------------------
export type StreamEvent =
  | { type: 'start'; conversation_id?: string; task_id?: string; model: string }
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; name: string; output: string; is_error: boolean }
  | { type: 'approval'; approval_id: string; title: string }
  | { type: 'turn'; turn: number }
  | { type: 'usage'; input_tokens: number; output_tokens: number }
  | { type: 'error'; message: string }
  | { type: 'done'; stop_reason: string | null };

export const RUNTIME_DEFAULT_URL = 'http://127.0.0.1:4317';
export const RUNTIME_TOKEN_HEADER = 'x-aero-runtime-token';
export * from './engine.js';
