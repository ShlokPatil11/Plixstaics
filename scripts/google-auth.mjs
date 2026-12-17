import { randomBytes } from 'node:crypto';
import * as oidc from 'openid-client';

const issuer = new URL('https://accounts.google.com');
const sessionCookie = '__Host-studio-session';
const loginCookie = '__Host-studio-login';
const sessionLifetime = 8 * 60 * 60;
const loginLifetime = 10 * 60;
const studioPages = new Set(['/', '/plix', '/plix/', '/joyun', '/joyun/']);

function cookie(name, value, lifetime) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${lifetime}`;
}

function cookies(header = '') {
  return new Map(header.split(';').map(entry => entry.trim().split('=')));
}

function addEntry(entries, data, lifetime, capacity) {
  const now = Date.now();
  for (const [id, entry] of entries) {
    if (entry.expiresAt <= now) entries.delete(id);
  }
  if (entries.size >= capacity) return null;
  const id = randomBytes(32).toString('base64url');
  entries.set(id, { ...data, expiresAt: now + lifetime * 1000 });
  return id;
}

function getEntry(entries, id) {
  const entry = entries.get(id);
  if (entry && entry.expiresAt > Date.now()) return entry;
  entries.delete(id);
}

function reply(res, status, message, isApi = false) {
  res.writeHead(status, { 'content-type': isApi ? 'application/json' : 'text/plain; charset=utf-8' });
  res.end(isApi ? JSON.stringify({ error: message }) : message);
}

function redirect(res, location) {
  res.writeHead(303, { location });
  res.end();
}

function page(res, heading, action) {
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'",
  });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${heading} · AI Studio</title>
    <style>body{font:1rem system-ui;background:#f8f7fb;color:#242238;display:grid;place-items:center;min-height:95vh;margin:0}
    main{width:min(80vw,26rem);padding:2rem;background:white;border:1px solid #dedbe7;border-radius:1rem}
    a,button{font:inherit}p{line-height:1.5}</style>
    <main><h1>${heading}</h1>${action}</main></html>`);
}

function authorizedEmail(claims, allowedEmails) {
  if (claims?.email_verified !== true || typeof claims.email !== 'string' || !claims.sub) return null;
  const email = claims.email.toLowerCase();
  // Google is authoritative for Gmail addresses and managed Google Workspace accounts.
  if (!email.endsWith('@gmail.com') && !claims.hd) return null;
  return allowedEmails.has(email) ? email : null;
}

export function createGoogleAuth(env, origin, client = oidc) {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = env;
  const allowedEmails = new Set((env.ALLOWED_EMAILS || '').toLowerCase().split(',').map(email => email.trim()).filter(Boolean));
  if (!clientId?.trim() || !clientSecret?.trim() || !allowedEmails.size) {
    throw new Error('Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and ALLOWED_EMAILS for hosted mode.');
  }
  if ([...allowedEmails].some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new Error('ALLOWED_EMAILS must be a comma-separated list of individual email addresses.');
  }

  const redirectUri = new URL('/auth/callback', origin).href;
  const sessions = new Map();
  const logins = new Map();
  let configuration;

  function getConfiguration() {
    configuration ??= client.discovery(issuer, clientId, clientSecret, client.ClientSecretPost(clientSecret), {
      execute: [client.enableNonRepudiationChecks],
    }).catch(error => {
      configuration = undefined;
      throw error;
    });
    return configuration;
  }

  return async function authenticate(req, res, url) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const { pathname } = url;
    const isApi = /^\/(?:joyun\/)?api(?:\/|$)/.test(pathname);
    const requestCookies = cookies(req.headers.cookie);
    const sessionId = requestCookies.get(sessionCookie);
    const session = getEntry(sessions, sessionId);
    const user = session && allowedEmails.has(session.email) ? session : null;
    const readOnly = req.method === 'GET' || req.method === 'HEAD';
    if (!readOnly && req.headers.origin !== origin) {
      reply(res, 403, 'Request origin is not allowed.', isApi);
      return;
    }

    if (req.method === 'GET' && pathname === '/auth/login') {
      const requested = url.searchParams.get('next');
      const next = studioPages.has(requested) ? requested : '/';
      if (user) return redirect(res, next);
      page(res, 'Sign in to AI Studio',
        `<p>Use an approved Google account to open PLIX and Joyun.</p>
         <a href="/auth/google?next=${encodeURIComponent(next)}">Continue with Google</a>`);
      return;
    }

    if (req.method === 'GET' && pathname === '/auth/google') {
      const config = await getConfiguration();
      const state = client.randomState();
      const nonce = client.randomNonce();
      const verifier = client.randomPKCECodeVerifier();
      const challenge = await client.calculatePKCECodeChallenge(verifier);
      const requested = url.searchParams.get('next');
      const next = studioPages.has(requested) ? requested : '/';
      logins.delete(requestCookies.get(loginCookie));
      const loginId = addEntry(logins, { state, nonce, verifier, next }, loginLifetime, 256);
      if (!loginId) return reply(res, 429, 'Too many sign-in attempts. Try again shortly.');
      const authorizationUrl = client.buildAuthorizationUrl(config, {
        redirect_uri: redirectUri, scope: 'openid email', prompt: 'select_account',
        state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
      });
      res.setHeader('Set-Cookie', cookie(loginCookie, loginId, loginLifetime));
      return redirect(res, authorizationUrl.href);
    }

    if (req.method === 'GET' && pathname === '/auth/callback') {
      const loginId = requestCookies.get(loginCookie);
      const login = getEntry(logins, loginId);
      logins.delete(loginId);
      res.setHeader('Set-Cookie', cookie(loginCookie, '', 0));
      if (!login || url.searchParams.get('state') !== login.state) {
        return reply(res, 400, 'This sign-in attempt expired or was invalid. Start again at /auth/login.');
      }
      let claims;
      try {
        const tokens = await client.authorizationCodeGrant(await getConfiguration(), url, {
          pkceCodeVerifier: login.verifier, expectedState: login.state, expectedNonce: login.nonce,
        });
        claims = tokens.claims();
      } catch {
        return reply(res, 400, 'Google sign-in could not be verified. Start again at /auth/login.');
      }
      const email = authorizedEmail(claims, allowedEmails);
      if (!email) return reply(res, 403, 'This Google account does not have access to AI Studio.');
      sessions.delete(sessionId);
      const id = addEntry(sessions, { email, sub: claims.sub }, sessionLifetime, 512);
      if (!id) return reply(res, 503, 'AI Studio has too many active sessions. Try again later.');
      res.setHeader('Set-Cookie', [cookie(loginCookie, '', 0), cookie(sessionCookie, id, sessionLifetime)]);
      res.setHeader('Clear-Site-Data', '"storage"');
      return redirect(res, login.next);
    }

    if (!user) {
      if (readOnly && studioPages.has(pathname)) {
        return redirect(res, '/auth/login?next=' + encodeURIComponent(pathname));
      }
      return reply(res, 401, 'Sign in to AI Studio to continue.', isApi);
    }

    if (pathname === '/auth/logout') {
      if (req.method === 'GET') {
        page(res, 'Sign out of AI Studio', '<form method="post"><button>Sign out</button></form>');
      } else if (req.method === 'POST') {
        sessions.delete(sessionId);
        logins.delete(requestCookies.get(loginCookie));
        res.setHeader('Set-Cookie', [cookie(sessionCookie, '', 0), cookie(loginCookie, '', 0)]);
        res.setHeader('Clear-Site-Data', '"storage"');
        redirect(res, '/auth/login');
      } else {
        reply(res, 405, 'Method not allowed.');
      }
      return;
    }
    return user;
  };
}
