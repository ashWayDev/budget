import test from 'node:test';
import assert from 'node:assert/strict';
import { newPair, pairLink, parsePairLink, seal, unseal } from '../public/pair.js';
import encodeQR from '../public/vendor/qr/index.js';
import decodeQR from '../public/vendor/qr/decode.js';

const importKey = (key) => crypto.subtle.importKey('raw', Buffer.from(key, 'hex'), 'AES-GCM', false, ['encrypt', 'decrypt']);

test('QR로 만든 연결 정보를 다시 읽고, 다른 주소의 것은 거부한다', () => {
  const pair = newPair();
  const link = pairLink(pair, 'https://a.example');
  const grid = encodeQR(link, 'raw', { ecc: 'medium', border: 4 });
  const size = grid.length * 6;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1)
    if (grid[Math.floor(y / 6)][Math.floor(x / 6)]) data.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
  assert.deepEqual(parsePairLink(decodeQR({ width: size, height: size, data }), 'https://a.example'), pair);
  assert.equal(parsePairLink(link, 'https://b.example'), null);
  assert.equal(parsePairLink('아무 글자', 'https://a.example'), null);
});

test('열쇠와 보낸 쪽이 맞아야만 내용을 읽는다', async () => {
  const key = await importKey(newPair().key);
  const sealed = await seal(key, 'phone', { name: '월세' });
  assert.deepEqual(await unseal(key, 'phone', sealed), { name: '월세' });
  assert.ok(!Buffer.from(sealed).includes('월세'));
  await assert.rejects(unseal(key, 'viewer', sealed));
  await assert.rejects(unseal(await importKey(newPair().key), 'phone', sealed));
});
