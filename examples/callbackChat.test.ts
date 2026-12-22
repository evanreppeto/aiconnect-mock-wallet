// What a site's own tests look like with the mock wallet. The model is scripted. The tools, the approval step and
// the conversation loop are the real ones.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { AiConnect } from '@tensorpass/aiconnect';
import type { ApprovalAnswer, ConnectedState } from '@tensorpass/aiconnect';
import { callTool, createMockWallet, fail, say, toolResults } from '../src/index.ts';
import type { Reply } from '../src/index.ts';
import { browserPage } from '../test/page.ts';
import { askCompany, companyTools } from './callbackChat.ts';

browserPage();
let callbacks: Record<string, unknown>[];
let uninstall = () => {};
beforeEach(() => { callbacks = []; });
afterEach(() => uninstall());

async function ask(script: Reply[], answer: ApprovalAnswer) {
  const wallet = createMockWallet({ script });
  uninstall = wallet.install();
  const client = new AiConnect({ siteKey: 'tpk_test' });
  const { session } = await client.settledState() as ConnectedState;
  const question = 'My basement flooded, I am in 60614.';
  const run = askCompany({ session, tools: companyTools(callbacks), question, ask: async () => answer });
  return { wallet, run };
}

const CALLBACK = callTool('request_callback', { problem: 'Flooded basement' });

test('a callback the visitor approves is requested once', async () => {
  const script = [callTool('check_area', { zip: '60614' }), CALLBACK, say('We will call.')];
  const { wallet, run } = await ask(script, 'approve');
  await run;
  assert.deepEqual(callbacks, [{ problem: 'Flooded basement' }]);
  const results = toolResults(wallet.chats[2]).map((result) => result.text);
  assert.deepEqual(results, ['{"served":true}', 'Callback requested']);
  wallet.assertScriptDone();
});

test('a callback the visitor declines is never requested, and the model is told so', async () => {
  const { wallet, run } = await ask([CALLBACK, say('No problem.')], 'decline');
  await run;
  assert.deepEqual(callbacks, []);
  assert.match(toolResults(wallet.chats[1])[0]?.text ?? '', /declined/);
});

test('a visitor who runs out of credit after the callback still has it, once', async () => {
  const { run } = await ask([CALLBACK, fail('account_no_credit')], 'approve');
  await assert.rejects(run, { code: 'account_no_credit' });
  assert.equal(callbacks.length, 1);
});
