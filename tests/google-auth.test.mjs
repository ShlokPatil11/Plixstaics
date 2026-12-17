import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGoogleAuth } from '../scripts/google-auth.mjs';

const origin = 'https://studio.example';
const env = {
  GOOGLE_CLIENT_ID: 'client',
  GOOGLE_CLIENT_SECRET: 'secret',
  ALLOWED_EMAILS: 'Approved@gmail.com, outsider@example.com',
};

function fixture(claims) {
  const provider = {
    discovery: async () => ({}),
    ClientSecretPost: () => {},
    randomState: () => 'state',
    randomNonce: () => 'nonce',
    randomPKCECodeVerifier: () => 'verifier',
    calculatePKCECodeChallenge: async () => 'challenge',
    buildAuthorizationUrl: (_config, params) => new URL('https://accounts.google.com/?' + new URLSearchParams(params)),
    authorizationCodeGrant: async (_config, url, checks) => {
      assert.equal(url.origin, origin);
      assert.deepEqual(checks, { pkceCodeVerifier: 'verifier', expectedState: 'state', expectedNonce: 'nonce' });
      return { claims: () => claims };
    },
  };
  const authenticate = createGoogleAuth(env, origin, provider);
  return async (path, { method = 'GET', headers = {} } = {}) => {
    const response = {
      headers: new Map(),
      setHeader(key, value) { this.headers.set(key.toLowerCase(), value); },
      writeHead(status, entries) {
        this.status = status;
        for (const [key, value] of Object.entries(entries || {})) this.setHeader(key, value);
      },
      end(body) { this.body = body; },
    };
    response.user = await authenticate({ method, headers }, response, new URL(path, origin));
    return response;
  };
}

function firstCookie(header) {
  return header.split(';')[0];
}

test('Google login gates both studios and logout revokes the session', async () => {
  const request = fixture({ sub: '1234', email: 'approved@gmail.com', email_verified: true });
  assert.equal((await request('/api/generate', { method: 'POST', headers: { origin } })).status, 401);
  assert.equal((await request('/joyun/api/status')).status, 401);
  assert.equal((await request('/joyun/')).headers.get('location'), '/auth/login?next=%2Fjoyun%2F');

  const start = await request('/auth/google?next=%2Fjoyun%2F');
  const googleUrl = new URL(start.headers.get('location'));
  assert.equal(googleUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(googleUrl.searchParams.get('redirect_uri'), origin + '/auth/callback');
  const loginCookie = firstCookie(start.headers.get('set-cookie'));
  const callback = await request('/auth/callback?code=code&state=state', { headers: { cookie: loginCookie } });
  assert.equal(callback.headers.get('location'), '/joyun/');
  const sessionHeader = callback.headers.get('set-cookie')[1];
  assert.match(sessionHeader, /; Path=\/; HttpOnly; Secure; SameSite=Lax;/);
  const cookie = firstCookie(sessionHeader);

  for (const path of ['/api/status', '/joyun/api/status']) {
    assert.equal((await request(path, { headers: { cookie } })).user.sub, '1234');
  }
  assert.equal((await request('/joyun/api/generate', { method: 'POST', headers: { cookie, origin: 'https://other.example' } })).status, 403);
  assert.equal((await request('/auth/callback?code=code&state=state', { headers: { cookie: loginCookie } })).status, 400);
  assert.equal((await request('/auth/logout', { method: 'POST', headers: { cookie, origin } })).status, 303);
  assert.equal((await request('/api/status', { headers: { cookie } })).status, 401);
});

test('sign-in rejects accounts outside the verified Google allowlist', async () => {
  for (const claims of [
    { sub: 'other', email: 'other@gmail.com', email_verified: true },
    { sub: 'unverified', email: 'approved@gmail.com', email_verified: false },
    { sub: 'non-Google email', email: 'outsider@example.com', email_verified: true },
  ]) {
    const request = fixture(claims);
    const start = await request('/auth/google');
    const cookie = firstCookie(start.headers.get('set-cookie'));
    const callback = await request('/auth/callback?code=code&state=state', { headers: { cookie } });
    assert.equal(callback.status, 403);
  }
});
