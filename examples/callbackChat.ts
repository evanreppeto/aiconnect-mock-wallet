// A small site feature to test: the chat of a made up water damage company. The model may look up whether an area is
// served, and may ask for a callback, which the visitor approves first.

import { runConversation } from '@tensorpass/aiconnect';
import type { ApprovalAnswer, ProviderSession, ToolSource } from '@tensorpass/aiconnect';

const SERVED = new Set(['60601', '60614']);

/** The company's tools. A callback the visitor approved lands in `callbacks`. */
export function companyTools(callbacks: Record<string, unknown>[]): ToolSource {
  return {
    listTools: async () => [
      {
        name: 'check_area', description: 'Whether a ZIP code is served.', annotations: { readOnlyHint: true },
        inputSchema: { type: 'object', properties: { zip: { type: 'string' } }, required: ['zip'] },
      },
      {
        name: 'request_callback', description: 'Asks the company to call the visitor back.',
        inputSchema: { type: 'object', properties: { problem: { type: 'string' } }, required: ['problem'] },
      },
    ],
    async callTool(name, args) {
      if (name === 'check_area') {
        return JSON.stringify({ served: SERVED.has(String(args.zip)) });
      }
      callbacks.push(args);
      return 'Callback requested';
    },
  };
}

/** Asks one question. `ask` shows the visitor the approval card and resolves with their answer. */
export function askCompany({ session, tools, question, ask }: {
  session: ProviderSession; tools: ToolSource; question: string; ask: () => Promise<ApprovalAnswer>;
}) {
  return runConversation({
    session,
    tools,
    messages: [
      { role: 'system', content: 'You help people with water damage. Check the area before you offer a callback.' },
      { role: 'user', content: question },
    ],
    approval: { policy: { mode: 'ask' }, ask },
  });
}
