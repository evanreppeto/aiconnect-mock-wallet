// The smallest browser page the SDK's client runs on in Node: a window, storage and an address.

import { after } from 'node:test';

/** Turns this test file's process into a page, and back once its tests are over. */
export function browserPage(): void {
  const events = new EventTarget();
  const stored = new Map<string, string>();
  const page = {
    window: globalThis,
    location: new URL('https://shop.example/'),
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  };
  for (const [name, value] of Object.entries(page)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  after(() => Object.keys(page).forEach((name) => Reflect.deleteProperty(globalThis, name)));
}
