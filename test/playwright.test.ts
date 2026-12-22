// What `installMockWallet` sends to a browser, run in an empty JavaScript realm that holds only what a page has. It
// reads the built package, as a site's tests do. It proves the script stands alone. It is not a real browser.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import type { WalletChatParams } from '@tensorpass/aiconnect';
import { say } from '../src/index.ts';
import type { PageLike, PageWalletOptions } from '../src/playwright.ts';

const { installMockWallet } = await import('../dist/playwright.js') as typeof import('../src/playwright.ts');

async function openPage(options: PageWalletOptions, isActive = true) {
  const events = new EventTarget();
  const realm: Record<string, unknown> = {
    structuredClone, setTimeout, CustomEvent, navigator: { userActivation: { isActive } },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  };
  realm.window = realm;
  createContext(realm);
  const page: PageLike = {
    addInitScript: async ({ content }) => runInContext(content, realm),
    evaluate: async (script) => structuredClone(await runInContext(script, realm)),
  };
  const wallet = await installMockWallet(page, options);
  const request = (method: string, params?: unknown) => (
    runInContext(`window.aiwallet.request(${JSON.stringify(method)}, ${JSON.stringify(params)})`, realm)
  );
  return { wallet, events, request };
}

const CHAT: WalletChatParams = { messages: [{ role: 'user', content: 'Hi' }] };

test('the wallet runs from its source text alone and records the page\'s chats', async () => {
  const { wallet, request } = await openPage({ script: [say('Hello')] });
  assert.equal((await request('chat', CHAT)).message.content, 'Hello');
  assert.deepEqual(await wallet.chats(), [CHAT]);
});

test('the wallet announces itself again when a page asks', async () => {
  const { events } = await openPage({});
  const announced: boolean[] = [];
  events.addEventListener('aiwallet:announce', (event) => announced.push((event as CustomEvent).detail.isAIWallet));
  events.dispatchEvent(new Event('aiwallet:request'));
  assert.deepEqual(announced, [true]);
});

test('connect outside a click is refused, as the real wallet refuses it', async () => {
  const unasked = await openPage({ approved: false }, false);
  await assert.rejects(unasked.request('connect'), { code: 'approval_needed', status: 403 });
  const clicked = await openPage({ approved: false }, true);
  assert.equal((await clicked.request('connect')).connected, true);
});

test('a test can switch the account and remove the site while the page is open', async () => {
  const { wallet, request } = await openPage({});
  await wallet.switchAccount({ providerName: 'Gemini' });
  assert.equal((await request('status')).providerName, 'Gemini');
  await wallet.revoke();
  assert.equal((await request('status')).connected, false);
});
