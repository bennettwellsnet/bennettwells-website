// Tests for the photo lookup in worker.js. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { verifyAccess, cleanItems, identify, itemsFromText } from '../worker.js';

const TEAM = 'example.cloudflareaccess.com';
const AUD = 'aud-123';

const { publicKey, privateKey } = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true, ['sign', 'verify'],
);
const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'k1', alg: 'RS256' };

function b64url(bytes) {
  return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function token(over = {}, kid = 'k1') {
  const now = Math.floor(Date.now() / 1000);
  const h = b64url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid })));
  const p = b64url(new TextEncoder().encode(JSON.stringify({
    aud: [AUD], iss: `https://${TEAM}`, email: 'me@example.com', exp: now + 600, iat: now, ...over,
  })));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(h + '.' + p));
  return `${h}.${p}.${b64url(new Uint8Array(sig))}`;
}

const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ANTHROPIC_API_KEY: 'test-key' };

function fakeFetch(anthropicReply, calls = []) {
  return async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/cdn-cgi/access/certs')) {
      return new Response(JSON.stringify({ keys: [jwk] }));
    }
    if (String(url) === 'https://api.anthropic.com/v1/messages') {
      return anthropicReply();
    }
    throw new Error('unexpected fetch ' + url);
  };
}

function req(headers = {}, body) {
  return new Request('https://bennettwells.net/api/identify', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? JSON.stringify({ image: 'QUJD', mediaType: 'image/jpeg' }) : body,
  });
}

test('verifyAccess accepts a valid Access token from the header or the cookie', async () => {
  const f = fakeFetch();
  assert.equal(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': await token() }), env, f), 'me@example.com');
  assert.equal(await verifyAccess(req({ Cookie: 'a=1; CF_Authorization=' + (await token()) }), env, f), 'me@example.com');
});

test('verifyAccess rejects missing, expired, wrong-audience, wrong-issuer and tampered tokens', async () => {
  const f = fakeFetch();
  assert.equal(await verifyAccess(req(), env, f), '');
  assert.equal(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': await token({ exp: 10 }) }), env, f), '');
  assert.equal(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': await token({ aud: ['other'] }) }), env, f), '');
  assert.equal(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': await token({ iss: 'https://evil.example' }) }), env, f), '');
  assert.equal(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': await token({}, 'nokey') }), env, f), '');
  const t = (await token()).split('.');
  const forged = b64url(new TextEncoder().encode(JSON.stringify({ aud: [AUD], iss: `https://${TEAM}`, email: 'x', exp: 9e9 })));
  assert.equal(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': `${t[0]}.${forged}.${t[2]}` }), env, f), '');
  assert.equal(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': 'junk' }), env, f), '');
});

test('verifyAccess fails closed when Access is not configured', async () => {
  const t = await token();
  assert.equal(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': t }), { ...env, ACCESS_AUD: '' }, fakeFetch()), '');
  assert.equal(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': t }), { ...env, ACCESS_TEAM_DOMAIN: '' }, fakeFetch()), '');
});

test('identify refuses signed-out requests without calling Claude', async () => {
  const calls = [];
  const res = await identify(req(), env, fakeFetch(() => { throw new Error('should not call'); }, calls));
  assert.equal(res.status, 401);
  assert.ok(!calls.some((c) => c.url.includes('anthropic')));
});

test('identify sends the photo to Claude and returns cleaned items', async () => {
  const calls = [];
  const reply = () => new Response(JSON.stringify({
    content: [{ type: 'tool_use', name: 'record_items', input: { items: [
      { name: 'Oak dresser', cuft: 24.6, replace: 650, resale: 120, confidence: 'high', note: 'Good shape' },
      { name: 'Lamp', cuft: -3, replace: 'abc', resale: 15, confidence: 'weird' },
    ] } }],
  }));
  const res = await identify(req({ 'Cf-Access-Jwt-Assertion': await token() }), env, fakeFetch(reply, calls));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.items[0], { name: 'Oak dresser', cuft: 25, replace: 650, resale: 120, confidence: 'high', note: 'Good shape' });
  assert.deepEqual(body.items[1], { name: 'Lamp', cuft: 0, replace: 0, resale: 15, confidence: 'low', note: '' });
  const call = calls.find((c) => c.url.includes('anthropic'));
  assert.equal(call.init.headers['x-api-key'], 'test-key');
  const sent = JSON.parse(call.init.body);
  assert.equal(sent.messages[0].content[0].source.data, 'QUJD');
  assert.equal(sent.tool_choice.type, 'auto');
  assert.equal(sent.tools[0].name, 'record_items');
});

test('identify rejects bad images and reports a missing key', async () => {
  const t = await token();
  const f = fakeFetch(() => { throw new Error('should not call'); });
  assert.equal((await identify(req({ 'Cf-Access-Jwt-Assertion': t }, JSON.stringify({ image: 'QUJD', mediaType: 'image/gif' })), env, f)).status, 400);
  assert.equal((await identify(req({ 'Cf-Access-Jwt-Assertion': t }, JSON.stringify({ image: '<script>', mediaType: 'image/jpeg' })), env, f)).status, 400);
  assert.equal((await identify(req({ 'Cf-Access-Jwt-Assertion': t }, 'not json'), env, f)).status, 400);
  assert.equal((await identify(req({ 'Cf-Access-Jwt-Assertion': t }), { ...env, ANTHROPIC_API_KEY: '' }, f)).status, 503);
});

test('identify passes on an upstream error without leaking details', async () => {
  const res = await identify(req({ 'Cf-Access-Jwt-Assertion': await token() }), env,
    fakeFetch(() => new Response('{"error":"secret detail"}', { status: 500 })));
  assert.equal(res.status, 502);
  assert.ok(!(await res.text()).includes('secret detail'));
});

test('cleanItems caps the list and the numbers', () => {
  assert.deepEqual(cleanItems(null), []);
  assert.equal(cleanItems(Array(60).fill({ name: 'x', cuft: 1, replace: 1, resale: 1 })).length, 40);
  assert.equal(cleanItems([{ name: 'x', cuft: 1e9, replace: 1e9, resale: 1 }])[0].cuft, 2000);
});

test('the Worker only answers /api routes and blocks GET on identify', async () => {
  const assets = { fetch: async () => new Response('asset') };
  const e = { ...env, ASSETS: assets };
  assert.equal((await worker.fetch(new Request('https://bennettwells.net/api/identify'), e)).status, 405);
  assert.equal((await worker.fetch(new Request('https://bennettwells.net/api/nope'), e)).status, 404);
  assert.equal((await worker.fetch(new Request('https://bennettwells.net/api/identify/signin'), e)).status, 401);
  assert.equal(await (await worker.fetch(new Request('https://bennettwells.net/index.html'), e)).text(), 'asset');
});

test('identify passes on the reason for a rejected request', async () => {
  const res = await identify(req({ 'Cf-Access-Jwt-Assertion': await token() }), env,
    fakeFetch(() => new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low.' } }), { status: 400 })));
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.ok(body.message.includes('(400): Your credit balance is too low.'));
});

test('identify falls back to items written as JSON text', async () => {
  const reply = () => new Response(JSON.stringify({
    content: [{ type: 'text', text: 'Here you go: {"items":[{"name":"Lamp","cuft":2,"replace":40,"resale":10,"confidence":"high"}]}' }],
  }));
  const res = await identify(req({ 'Cf-Access-Jwt-Assertion': await token() }), env, fakeFetch(reply));
  const body = await res.json();
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].name, 'Lamp');
  assert.deepEqual(itemsFromText([{ type: 'text', text: 'no json here' }]), []);
});
