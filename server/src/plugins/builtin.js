/**
 * Built-in plugin catalog. Every plugin declares its permissions up front.
 * Built-in tools execute natively on the server; the HTTP bridge is a real,
 * generic extension point for user-approved external tools.
 */
export const BUILTIN_PLUGINS = [
  {
    key: 'core-utilities',
    name: 'Core Utilities',
    description: 'Time awareness and exact arithmetic. Always safe, no network access.',
    category: 'System',
    permissions: [],
    builtin: true,
    tools: [
      { name: 'get_current_time', description: 'Current date and time in your timezone.' },
      { name: 'calculate', description: 'Exact arithmetic for prices, budgets and conversions.' },
    ],
  },
  {
    key: 'memory-tools',
    name: 'Memory Tools',
    description: 'Let EVA search and save long-term memories during a conversation.',
    category: 'Memory',
    permissions: ['memory:read', 'memory:write'],
    builtin: true,
    tools: [
      { name: 'memory_search', description: 'Search approved memories.' },
      { name: 'memory_save', description: 'Save a durable memory.' },
    ],
  },
  {
    key: 'file-tools',
    name: 'File Intelligence',
    description: 'Read the text of files you have uploaded to EVA.',
    category: 'Files',
    permissions: ['files:read'],
    builtin: true,
    tools: [
      { name: 'list_files', description: 'List uploaded files.' },
      { name: 'read_file', description: 'Read a file’s extracted text.' },
    ],
  },
  {
    key: 'web-research',
    name: 'Web Research',
    description: 'Fetch public web pages for research and fact-checking.',
    category: 'Research',
    permissions: ['network'],
    builtin: true,
    tools: [{ name: 'web_fetch', description: 'Fetch and read a public web page.' }],
  },
  {
    key: 'http-bridge',
    name: 'HTTP Tool Bridge',
    description:
      'Connect EVA to any approved HTTP tool endpoint you control. EVA sends the tool name and arguments; your endpoint returns JSON.',
    category: 'Developer',
    permissions: ['network', 'external:execute'],
    builtin: false,
    requiresConfig: true,
    configFields: [
      { key: 'endpoint', label: 'Endpoint URL', type: 'url', required: true },
      { key: 'token', label: 'Bearer token', type: 'password', secret: true },
    ],
    tools: [
      {
        name: 'call',
        description: 'Call the configured external tool endpoint with a tool name and arguments.',
        parameters: {
          type: 'object',
          properties: {
            tool: { type: 'string' },
            arguments: { type: 'object' },
          },
          required: ['tool'],
        },
      },
    ],
  },
];

export function findPlugin(key) {
  return BUILTIN_PLUGINS.find((p) => p.key === key) || null;
}

/** Built-in tool names each plugin is allowed to expose. */
export function builtinToolNames(pluginKey) {
  return (findPlugin(pluginKey)?.tools || []).map((t) => t.name);
}
