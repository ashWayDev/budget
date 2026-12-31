// 컴퓨터(viewer)와 휴대폰(phone) 사이의 암호화된 연결.
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const random = () => crypto.getRandomValues(new Uint8Array(16));

export const newPair = () => ({ id: hex(random()), key: hex(random()) });

// 열쇠는 주소의 # 뒤에 둔다. 이 부분은 서버로 전송되지 않는다.
export const pairLink = ({ id, key }, origin) => `${origin}/#pair=${id}.${key}`;

export function parsePairLink(text, origin) {
  const match = String(text).match(/^(https?:\/\/[^/]+)\/#pair=([0-9a-f]{32})\.([0-9a-f]{32})$/);
  return match && match[1] === origin ? { id: match[2], key: match[3] } : null;
}

const importKey = (key) =>
  crypto.subtle.importKey('raw', Uint8Array.from(key.match(/../g), (h) => parseInt(h, 16)), 'AES-GCM', false, ['encrypt', 'decrypt']);

// 보낸 쪽(role)도 함께 인증해서, 내가 보낸 것을 되돌려 받아도 상대의 것으로 읽지 않는다.
const options = (iv, role) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(role) });

export async function seal(cryptoKey, role, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt(options(iv, role), cryptoKey, new TextEncoder().encode(JSON.stringify(data)));
  const out = new Uint8Array(12 + body.byteLength);
  out.set(iv);
  out.set(new Uint8Array(body), 12);
  return out;
}

export async function unseal(cryptoKey, role, buffer) {
  const bytes = new Uint8Array(buffer);
  const body = await crypto.subtle.decrypt(options(bytes.slice(0, 12), role), cryptoKey, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(body));
}

// 끊기면 스스로 다시 잇는다. onStatus: 'connecting' | 'waiting' | 'linked', onEnd: 'taken' | 'expired'
export function openPair({ id, key }, role, base, { onStatus, onJoin, onMessage, onEnd }) {
  const other = role === 'phone' ? 'viewer' : 'phone';
  const token = hex(random());
  const ready = importKey(key);
  let ws;
  let closed = false;
  let retry;
  let delay = 500;
  let heard = 0;
  let queue = Promise.resolve(); // 보내고 받는 순서를 지킨다
  const step = (work) => { queue = queue.then(work).catch(() => {}); return queue; };

  function connect() {
    clearTimeout(retry);
    if (closed) return;
    onStatus('connecting');
    const socket = new WebSocket(`${base}/api/pair/${id}?role=${role}`, ['budget', token]);
    ws = socket;
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => { delay = 500; heard = Date.now(); onStatus('waiting'); };
    socket.onmessage = ({ data }) => {
      if (closed || ws !== socket) return;
      heard = Date.now();
      if (data === 'join') { onStatus('linked'); onJoin?.(); }
      else if (data === 'leave') onStatus('waiting');
      else if (typeof data !== 'string') step(async () => { const message = await unseal(await ready, other, data); if (!closed) onMessage?.(message); });
    };
    socket.onclose = ({ code }) => {
      if (closed || ws !== socket) return;
      if (code === 4003 || code === 4004) { close(); onEnd(code === 4003 ? 'taken' : 'expired'); return; }
      onStatus('connecting');
      retry = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 10000);
    };
  }

  const beat = setInterval(() => {
    if (ws?.readyState !== 1) return;
    if (Date.now() - heard > 50000) { ws.close(); ws = null; connect(); } else ws.send('ping');
  }, 20000);

  function close() {
    closed = true;
    clearTimeout(retry);
    clearInterval(beat);
    ws?.close();
  }

  connect();
  return {
    send: (data) => step(async () => { const sealed = await seal(await ready, role, data); if (ws?.readyState === 1) ws.send(sealed); }),
    // 화면이 다시 켜졌을 때 기다리지 않고 바로 잇는다
    wake() {
      if (closed || ws?.readyState === 0) return;
      if (ws?.readyState !== 1) { connect(); return; }
      // 열려 있다고 나와도 꺼진 동안 끊겼을 수 있다. 대답이 없으면 새로 잇는다.
      const socket = ws;
      const asked = Date.now();
      socket.send('ping');
      setTimeout(() => { if (!closed && ws === socket && heard < asked) { ws = null; socket.close(); connect(); } }, 3000);
    },
    close: () => step(close),
  };
}
