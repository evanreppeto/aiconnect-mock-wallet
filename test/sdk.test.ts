// The mock wallet against the real SDK: what `AiConnect`, `runConversation` and `AiConnect.fetch` do with it.

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  AiConnect, createChatGuard, failureCodeOf, runConversation, WALLET_FAILURE_CODES,
} from '@tensorpass/aiconnect';
import type { ConnectedState, ToolSource } from '@tensorpass/aiconnect';
import { callTool, callTools, createMockWallet, fail, say, stall, toolResults, WALLET_FAILURES } from '../src/index.ts';
import type { MockWalletOptions, PlayableFailure } from '../src/index.ts';
import { browserPage } from './page.ts';

browserPage();
let uninstall = () => {};
afterEach(() => uninstall());

async function openPage(options: MockWalletOptions) {
  const wallet = createMockWallet(options);
  uninstall = wallet.install();
  const client = new AiConnect({ siteKey: 'tpk_test' });
  await client.settledState();
  return { wallet, client };
}

function sessionOf(client: AiConnect) {
  assert.equal(client.state.status, 'connected');
  return (client.state as ConnectedState).session;
}

const ASK = [{ role: 'user' as const, content: 'A calm book?' }];
const books: ToolSource = {
  listTools: async () => [{ name: 'search_books', description: 'Search', inputSchema: { type: 'object' } }],
  callTool: async () => '["Piranesi"]',
};

test('a site the visitor approved before connects on load and names the account', async () => {
  const { client } = await openPage({ account: { providerName: 'Claude' } });
  assert.equal(client.state.status, 'connected');
  assert.equal((client.state as ConnectedState).providerName, 'Claude');
});

test('a new site connects when the visitor approves it, and disconnects', async () => {
  const { client } = await openPage({ approved: false });
  const seen = [client.state.status];
  client.subscribe((state) => seen.push(state.status));
  await client.connect();
  await client.disconnect();
  assert.equal(seen[0], 'disconnected');
  assert.ok(seen.includes('connected'));
  assert.equal(seen.at(-1), 'disconnected');
});

test('a declined connection reaches the page with its reason and its code', async () => {
  const { client } = await openPage({ approved: false, connect: fail('site_declined') });
  await client.connect();
  assert.deepEqual(client.state, {
    status: 'error', message: 'The visitor declined this site.', reason: 'declined', code: 'site_declined',
  });
});

test('the page follows the account the visitor switches to, and a site they remove', async () => {
  const { wallet, client } = await openPage({});
  wallet.switchAccount({ providerName: 'Gemini', model: 'other' });
  assert.equal((client.state as ConnectedState).providerName, 'Gemini');
  wallet.revoke();
  assert.equal(client.state.status, 'disconnected');
});

test('the tool loop runs the tool the script calls and sends its result back, guards on', async () => {
  const { wallet, client } = await openPage({
    script: [callTool('search_books', { mood: 'calm' }, 'Let me look.'), say('Try Piranesi.')],
  });
  const pieces: string[] = [];
  await runConversation({
    session: sessionOf(client), messages: ASK, tools: books, guard: createChatGuard(),
    onText: (piece) => pieces.push(piece),
  });

  assert.deepEqual(pieces, ['Let ', 'me ', 'look.', 'Try ', 'Piranesi.']);
  assert.equal(wallet.chats[0]?.tools?.[0]?.name, 'search_books');
  // The raw message carries the guard's salted tags, which `toolResults` takes off.
  assert.match(JSON.stringify(wallet.chats[1]?.messages), /<tool-result-/);
  assert.deepEqual(toolResults(wallet.chats[1]), [
    { toolCallId: 'call_1_1', name: 'search_books', text: '["Piranesi"]' },
  ]);
  wallet.assertScriptDone();
});

test('two calls of one answer get two ids', async () => {
  const call = { name: 'search_books', arguments: {} };
  const { wallet, client } = await openPage({ script: [callTools([call, call]), say('Done.')] });
  await runConversation({ session: sessionOf(client), messages: ASK, tools: books });
  assert.deepEqual(toolResults(wallet.chats[1]).map((result) => result.toolCallId), ['call_1_1', 'call_1_2']);
});

test('every failure the mock plays is read by the SDK under its own code', async () => {
  const codes = Object.keys(WALLET_FAILURES) as PlayableFailure[];
  const { client } = await openPage({ script: codes.map((code) => fail(code)) });
  for (const code of codes) {
    await assert.rejects(
      runConversation({ session: sessionOf(client), messages: ASK }),
      (error: Error & { status?: number }) => {
        assert.equal(failureCodeOf(error), code);
        assert.equal(error.status, WALLET_FAILURES[code].status);
        return true;
      },
    );
  }
});

// Fails when a release of the SDK adds a code, so the table is looked at again.
test('each failure code of the SDK is either played or known not to come from a wallet\'s chat', () => {
  const notPlayed = [
    'free_used', 'free_busy', 'free_refused', 'free_week_used', // TensorPass's free answers, with no wallet
    'site_dictation_limit', 'dictation_unavailable', // dictation, which the mock leaves out
    'site_tools_failed', 'tool_images_unsupported', // set by the SDK on the page
  ];
  assert.deepEqual([...Object.keys(WALLET_FAILURES), ...notPlayed].sort(), [...WALLET_FAILURE_CODES].sort());
});

test('an answer that fails after some text streams that text first', async () => {
  const { client } = await openPage({ script: [fail('answer_interrupted', { after: 'Try Pira' })] });
  let text = '';
  const run = runConversation({ session: sessionOf(client), messages: ASK, onText: (piece) => { text += piece; } });
  await assert.rejects(run, { code: 'answer_interrupted' });
  assert.equal(text, 'Try Pira');
});

test('Stop ends an answer that stalls, with the signal\'s own reason', { timeout: 2000 }, async () => {
  const { client } = await openPage({ script: [stall('Thinking')] });
  const stop = new AbortController();
  const run = runConversation({
    session: sessionOf(client), messages: ASK, signal: stop.signal, onText: () => stop.abort(new Error('stopped')),
  });
  await assert.rejects(run, { message: 'stopped' });
});

test('an OpenAI style request gets its answer through AiConnect.fetch', async () => {
  const { client } = await openPage({ script: [say('Hello there.')] });
  const response = await client.fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'any', messages: ASK }),
  });
  assert.equal(response.status, 200);
  const body = await response.json() as { choices: { message: { content: string } }[] };
  assert.equal(body.choices[0]?.message.content, 'Hello there.');
});
