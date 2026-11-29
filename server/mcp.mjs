import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { openStore } from './store.mjs';
import { createMcpServer } from './mcp-tools.mjs';
const store = openStore();
const server = createMcpServer(store);
await server.connect(new StdioServerTransport());
