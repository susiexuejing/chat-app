'use strict';
/* global exports */
const DEV_ORIGIN = 'https://dev.douhaoyu.cn';
const SESSION_PATH = '/ceshi/api/auth/v1/session';

// The server resolves the existing HttpOnly session. No cookies, identity,
// questionnaire results or chat records are read by this client.
async function readProductSession(browser, signal) {
  if (signal?.aborted || browser?.location?.origin !== DEV_ORIGIN || typeof browser.fetch !== 'function') {
    return 'unavailable';
  }
  try {
    const response = await browser.fetch(SESSION_PATH, {
      method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
    });
    if (signal?.aborted) return 'unavailable';
    if (response.status === 401) return 'signed-out';
    if (response.status !== 200) return 'unavailable';
    const value = await response.json();
    return !signal?.aborted && value?.status === 'signed-in' ? 'signed-in' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}
exports.readProductSession = readProductSession;
