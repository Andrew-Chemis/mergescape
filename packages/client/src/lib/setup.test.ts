/**
 * What the address says when GitHub sends the browser back from the App's install page (F-08): the two
 * allowed `setup_action` values are read, remembered for the tab, and removed from the address together
 * with the installation id, which is never kept.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  consumeSetupAction,
  forgetSetupAction,
  rememberedInstallations,
  rememberInstallations,
  SETUP_KEY,
} from './setup';

function visit(path: string): void {
  window.history.replaceState(null, '', path);
}
const where = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

beforeEach(() => visit('/'));
afterEach(() => forgetSetupAction());

describe('consumeSetupAction', () => {
  it('reads setup_action=request, remembers it for the tab, and cleans the address', () => {
    visit('/?installation_id=123&setup_action=request#/');
    expect(consumeSetupAction()).toBe('request');
    expect(where()).toBe('/#/');
    expect(window.sessionStorage.getItem(SETUP_KEY)).toBe('request');
    // A reload with a clean address still knows.
    expect(consumeSetupAction()).toBe('request');
  });

  it('reads setup_action=install, does not remember it, and forgets an earlier request', () => {
    visit('/?setup_action=request');
    consumeSetupAction();
    visit('/?installation_id=9&setup_action=install#/settings');
    expect(consumeSetupAction()).toBe('install');
    expect(where()).toBe('/#/settings');
    expect(window.sessionStorage.getItem(SETUP_KEY)).toBeNull();
    expect(consumeSetupAction()).toBeNull();
  });

  it('never stores or returns the installation id', () => {
    visit('/?installation_id=987654&setup_action=request');
    consumeSetupAction();
    expect(JSON.stringify({ ...window.sessionStorage, ...window.localStorage })).not.toContain(
      '987654',
    );
    expect(where()).not.toContain('987654');
  });

  it.each(['update', 'REQUEST', '', 'request ', '<script>', 'install&setup_action=request'])(
    'ignores the value %j and still cleans the address',
    (value) => {
      visit(`/?setup_action=${encodeURIComponent(value)}&installation_id=5`);
      expect(consumeSetupAction()).toBeNull();
      expect(where()).toBe('/');
      expect(window.sessionStorage.getItem(SETUP_KEY)).toBeNull();
    },
  );

  it('keeps every other parameter, such as ?fixture=1, and the route', () => {
    visit('/app/?fixture=noinstall&setup_action=request&live=1&installation_id=1#/forge');
    expect(consumeSetupAction()).toBe('request');
    expect(where()).toBe('/app/?fixture=noinstall&live=1#/forge');
  });

  it('leaves an address with no setup parameters alone', () => {
    visit('/?fixture=1#/log');
    expect(consumeSetupAction()).toBeNull();
    expect(where()).toBe('/?fixture=1#/log');
  });

  it('forgets a remembered request on demand', () => {
    visit('/?setup_action=request');
    consumeSetupAction();
    forgetSetupAction();
    expect(consumeSetupAction()).toBeNull();
  });

  it('still works when session storage is blocked: the action is reported, just not remembered', () => {
    const real = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new Error('blocked');
      },
    });
    try {
      visit('/?setup_action=request');
      expect(consumeSetupAction()).toBe('request');
      expect(where()).toBe('/');
      expect(consumeSetupAction()).toBeNull();
      expect(() => forgetSetupAction()).not.toThrow();
    } finally {
      if (real) Object.defineProperty(window, 'sessionStorage', real);
    }
  });
});

describe('the installation ids a waiting request remembers', () => {
  it('keeps the ids the api showed beside the request, and reads them back after a reload', () => {
    visit('/?setup_action=request');
    consumeSetupAction();
    expect(rememberedInstallations()).toBeNull();
    rememberInstallations([11, 22]);
    expect(window.sessionStorage.getItem(SETUP_KEY)).toBe('request:11,22');
    expect(consumeSetupAction()).toBe('request');
    expect(rememberedInstallations()).toEqual([11, 22]);
    rememberInstallations([]);
    expect(rememberedInstallations()).toEqual([]);
    expect(consumeSetupAction()).toBe('request');
  });

  it('starts over when the player comes back from GitHub with a new request, and ends with the request', () => {
    visit('/?setup_action=request');
    consumeSetupAction();
    rememberInstallations([11]);
    visit('/?installation_id=5&setup_action=request');
    consumeSetupAction();
    expect(rememberedInstallations()).toBeNull();
    rememberInstallations([11]);
    forgetSetupAction();
    expect(rememberedInstallations()).toBeNull();
    expect(window.sessionStorage.getItem(SETUP_KEY)).toBeNull();
  });

  it('writes nothing when no request is waiting (an install is never remembered)', () => {
    visit('/?setup_action=install');
    consumeSetupAction();
    rememberInstallations([11]);
    expect(window.sessionStorage.getItem(SETUP_KEY)).toBeNull();
    expect(rememberedInstallations()).toBeNull();
  });

  it.each(['request:', 'request:1,,2', 'request:abc', 'request:1;2', 'install:1', 'requests:1'])(
    'ignores a damaged value %j',
    (value) => {
      window.sessionStorage.setItem(SETUP_KEY, value);
      if (value === 'request:') {
        expect(rememberedInstallations()).toEqual([]);
        return;
      }
      expect(rememberedInstallations()).toBeNull();
      expect(consumeSetupAction()).toBeNull();
    },
  );

  it('does not throw when storage is blocked', () => {
    const real = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new Error('blocked');
      },
    });
    try {
      expect(() => rememberInstallations([1])).not.toThrow();
      expect(rememberedInstallations()).toBeNull();
    } finally {
      if (real) Object.defineProperty(window, 'sessionStorage', real);
    }
  });
});
