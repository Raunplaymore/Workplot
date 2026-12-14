import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { readFileSync } from 'node:fs';
import { catalog, toolNamed } from './agent-tools.js';
const port = Number(process.argv[3] ?? 4310);
if (!process.argv[2] || !Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error('Expected grant file and optional local port');
const token = readFileSync(process.argv[2], 'utf8').trim();
if (!/^[a-f0-9]{64}$/.test(token)) throw Error('Invalid Workplot grant file');
const server = new Server(
  { name: 'workplot', version: '1.0.0' },
  { capabilities: { tools: {} } },
);
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: catalog,
}));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  const tool = toolNamed(params.name);
  const input = tool?.schema.safeParse(params.arguments ?? {});
  if (!input?.success) throw Error('Unknown tool or invalid arguments');
  try {
    const response = await fetch(
      'http://127.0.0.1:' + port + '/api/agent/v1/tools/' + params.name,
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: {
          Authorization: 'Bearer ' + token,
          'content-type': 'application/json',
        },
        body: JSON.stringify(input.data),
      },
    );
    const data = await response.json();
    return {
      isError: !response.ok,
      structuredContent: data,
      content: [{ type: 'text', text: JSON.stringify(data) }],
    };
  } catch {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: 'Workplot unavailable. Check the local server. For a start retry, keep the same requestId.',
        },
      ],
    };
  }
});
await server.connect(new StdioServerTransport());
