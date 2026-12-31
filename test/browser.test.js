import test from 'node:test';
import assert from 'node:assert/strict';
import { needsChrome, chromeLink, kakaoExternalLink } from '../public/browser.js';

const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)';
const WEBVIEW = 'Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

test('카카오톡과 다른 휴대폰 브라우저는 크롬으로 보낸다', () => {
  for (const ua of [
    `${WEBVIEW} KAKAOTALK 25.8.0`,
    WEBVIEW,
    `${ANDROID} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`,
    `${ANDROID} Chrome/140.0.0.0 Whale/3.0.0.0 Mobile Safari/537.36`,
    `${ANDROID} Chrome/140.0.0.0 Mobile Safari/537.36 EdgA/140.0.0.0`,
    'Mozilla/5.0 (Android 14; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0',
    `${IPHONE} Mobile/15E148 KAKAOTALK 25.8.0`,
    `${IPHONE} Version/18.0 Mobile/15E148 Safari/604.1 NAVER(inapp; search; 2000)`,
    `${IPHONE} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`,
  ]) assert.equal(needsChrome(ua), true, ua);
});

test('크롬, 아이폰 사파리, 컴퓨터는 그대로 둔다', () => {
  for (const ua of [
    `${ANDROID} Chrome/140.0.0.0 Mobile Safari/537.36`,
    `${ANDROID} Chrome/140.0.0.0 Safari/537.36`,
    `${IPHONE} Version/18.0 Mobile/15E148 Safari/604.1`,
    `${IPHONE} CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`,
    MAC,
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
  ]) assert.equal(needsChrome(ua), false, ua);
  assert.equal(needsChrome(MAC, 5), false); // 아이패드 사파리
});

test('크롬과 기본 브라우저로 여는 주소를 만든다', () => {
  const href = 'https://budget.ashway.space/';
  assert.equal(chromeLink(href, false), 'intent://budget.ashway.space/#Intent;scheme=https;package=com.android.chrome;end');
  assert.equal(chromeLink(href, true), 'googlechromes://budget.ashway.space/');
  assert.equal(kakaoExternalLink(href, 'KAKAOTALK 25.8.0'), 'kakaotalk://web/openExternal?url=https%3A%2F%2Fbudget.ashway.space%2F');
  assert.equal(kakaoExternalLink(href, 'NAVER'), null);
});
