'use strict';
/* global exports */
const DEV_ORIGIN = 'https://dev.douhaoyu.cn';
const SESSION_PATH = '/ceshi/api/auth/v1/session';
const SAFE_GENERATED_NAME = /^逗号鱼 · F-[A-F0-9]{8}$/;

// Server resolves the existing HttpOnly session and provides only an optional
// generated display name. Never persist a profile or accept phone/ID fields.
async function readProductSession(browser, signal) {
  if (signal?.aborted || browser?.location?.origin !== DEV_ORIGIN || typeof browser.fetch !== 'function') {
    return { status: 'unavailable' };
  }
  try {
    const response = await browser.fetch(SESSION_PATH, {
      method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
    });
    if (signal?.aborted) return { status: 'unavailable' };
    if (response.status === 401) return { status: 'signed-out' };
    if (response.status !== 200) return { status: 'unavailable' };
    const value = await response.json();
    if (signal?.aborted || value?.status !== 'signed-in') return { status: 'unavailable' };
    return { status: 'signed-in', displayName: typeof value.displayName === 'string' &&
      SAFE_GENERATED_NAME.test(value.displayName) && value.displayName === value.displayName.trim() ? value.displayName : null };
  } catch {
    return { status: 'unavailable' };
  }
}
exports.readProductSession = readProductSession;

// Reuse the account service's existing server-backed logout operation.
async function signOutProductSession(browser, signal) {
  if (signal?.aborted || browser?.location?.origin !== DEV_ORIGIN || typeof browser.fetch !== 'function') return false;
  try {
    const response = await browser.fetch('/ceshi/api/auth/v1/logout', {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: '{}',
      credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
    });
    return response.ok && (await response.json())?.status === 'signed-out' && !signal?.aborted;
  } catch {
    return false;
  }
}
exports.signOutProductSession = signOutProductSession;
