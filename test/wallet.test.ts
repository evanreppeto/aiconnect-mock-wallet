// The mock wallet alone, against the points of the wallet protocol that a hand written fake tends to miss.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatEvent, WalletChatParams } from '@tensorpass/aiconnect';
import { callTool, createMockWallet, fail, say } from '../src/index.ts';
import type { MockWalletOptions } from '../src/index.ts';

const CHAT: WalletChatParams = { messages: [{ role: 'user', content: 'Hi' }] };

async function eventsOf(options: MockWalletOptions) {
  const kinds: ChatEvent['kind'][] = [];
  const onEvent = (event: ChatEvent) => void kinds.push(event.kind);
  await createMockWallet(options).provider.request('chat', CHAT, onEvent).catch(() => undefined);
  return kinds;
}

test('start goes out once: before the first text, before a result without text, and not for a failure', async () => {
  assert.deepEqual(await eventsOf({ script: [say('One two')] }), ['start', 'text', 'text']);
  assert.deepEqual(await eventsOf({ script: [callTool('search')] }), ['start']);
  assert.deepEqual(await eventsOf({ script: [fail('provider_down')] }), []);
  assert.deepEqual(await eventsOf({ script: [fail('answer_interrupted', { after: 'One' })] }), ['start', 'text']);
});

test('a chat from a site that is not connected is refused and uses no reply', async () => {
  const wallet = createMockWallet({ approved: false, script: [say('Hi')] });
  await assert.rejects(wallet.provider.request('chat', CHAT), { status: 401, code: 'site_not_connected' });
  assert.equal(wallet.chats.length, 0);
});

test('a chat is recorded as it was sent, even when the page changes its messages later', async () => {
  const wallet = createMockWallet({ script: [say('Hi')] });
  const messages = [...CHAT.messages];
  await wallet.provider.request('chat', { messages });
  messages.push({ role: 'user', content: 'Later' });
  assert.equal(wallet.chats[0]?.messages.length, 1);
});

test('a request the real wallet could not receive fails here too', async () => {
  const wallet = createMockWallet({ script: [say('Hi')] });
  const request = wallet.provider.request('chat', { ...CHAT, options: { onDone: () => undefined } });
  await assert.rejects(request, { name: 'DataCloneError' });
});

test('a script that runs out says which call had no reply, and one left over fails the final check', async () => {
  const wallet = createMockWallet({ script: [say('One')] });
  assert.throws(() => wallet.assertScriptDone(), /has 1 replies and the page made 0/);
  await wallet.provider.request('chat', CHAT);
  wallet.assertScriptDone();
  await assert.rejects(wallet.provider.request('chat', CHAT), /no reply for model call 2/);
});

test('a function picks each reply from what the page sent', async () => {
  const wallet = createMockWallet({ script: (chat, index) => say(`${index}: ${chat.messages.length}`) });
  const answer = await wallet.provider.request('chat', CHAT) as { message: { content: string } };
  assert.equal(answer.message.content, '0: 1');
});

test('a stopped answer streams no more text, and one stopped before it starts uses no reply', async () => {
  const wallet = createMockWallet({ script: [say('One two three')] });
  const stop = new AbortController();
  const events: ChatEvent[] = [];
  const onEvent = (event: ChatEvent) => {
    events.push(event);
    if (event.kind === 'text') {
      stop.abort();
    }
  };
  await assert.rejects(wallet.provider.request('chat', CHAT, onEvent, stop.signal), { name: 'AbortError' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(events.length, 2);
  await assert.rejects(wallet.provider.request('chat', CHAT, undefined, stop.signal), { name: 'AbortError' });
  assert.equal(wallet.chats.length, 1);
});
