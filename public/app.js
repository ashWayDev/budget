import {
  monthId, followingMonth, emptyMonth, summarize, createMonth, applyTemplate, newFund, summarizeFund,
  payCard, parseAmount, parseSheet, mergeItems, validate, newId, groupItems, visibleRows, moveGroup, moveRow,
  spentOf, leftOf, setSpent, setAmount, pinnedList, setPin, movePin,
} from './logic.js';
import { exportXlsx, importXlsx, BackupError } from './backup.js';
import { isIOSDevice, needsChrome, chromeLink, kakaoExternalLink } from './browser.js';
import { newPair, pairLink, parsePairLink, openPair } from './pair.js';

const KEY = 'budget';
const $ = (id) => document.getElementById(id);
const won = (n) => `${n < 0 ? '-' : ''}₩${Math.abs(n).toLocaleString('ko-KR')}`;
const monthName = (id) => `${id.slice(0, 4)}년 ${Number(id.slice(5))}월`;
const shortMonth = (id) => id.replace('-', '.'); // 2026.12

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// ---------- 저장 ----------
function load() {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try {
      const saved = validate(JSON.parse(raw));
      if (saved) return saved;
    } catch { /* 아래에서 원본을 따로 보관 */ }
    localStorage.setItem(`${KEY}-damaged-${Date.now()}`, raw);
    alert('저장된 내용을 읽지 못했어요. 백업 파일이 있다면 메뉴에서 불러와 주세요.');
  }
  return { version: 1, template: { items: [] }, months: [{ ...emptyMonth(monthId()), pin: 1 }], funds: [] };
}

let state = load();
let index = state.months.length - 1;
let editing = false;
// 접어둔 그룹 이름. 화면 설정이라 기록과 따로 저장한다.
const COLLAPSED = `${KEY}-collapsed`;
let collapsed = new Set();
try { collapsed = new Set(JSON.parse(localStorage.getItem(COLLAPSED)) ?? []); } catch { /* 모두 펼친 상태로 시작 */ }

let remote = false; // 컴퓨터에서 휴대폰의 기록을 쓰는 중인지
let locked = false; // 휴대폰에 저장할 수 없는 동안 수정을 막는다(remote일 때만)
let view = 'month'; // 'month', 'template', 또는 별도 자금의 id
const current = () => state.months[index];
const fund = () => state.funds.find((f) => f.id === view);
const kind = () => (fund() ? 'fund' : view);
const list = () => fund() ?? (view === 'template' ? state.template : current()); // 지금 화면에 보이는 목록

function show(next) {
  view = next;
  editing = false;
  if (dialog.open) dialog.close();
  render();
  scrollTo(0, 0);
}

// 연결된 기기에서 받은 기록으로 바꾸되, 보고 있던 달과 탭은 유지한다. id는 기기마다 새로 붙으므로 순서로 찾는다.
function mergeState(next) {
  const month = current().id;
  const tab = state.funds.findIndex((f) => f.id === view);
  state = next;
  index = state.months.findIndex((m) => m.id === month);
  if (index < 0) index = state.months.length - 1;
  if (view !== 'month' && view !== 'template') view = state.funds[tab]?.id ?? 'month';
  if (dialog.open) dialog.close(); // 열린 창은 바뀌기 전의 항목을 가리킨다
  render();
}

// 저장소나 백업에서 통째로 바뀐 내용을 화면에 맞춘다.
function replaceState(next) {
  state = next;
  index = state.months.length - 1;
  show('month');
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    alert('휴대폰에 저장하지 못했어요. 저장 공간을 확인해 주세요.');
    return false;
  }
}

function commit() {
  if (remote) {
    sendEdit(); // 저장은 휴대폰이 한다. 이 기기에는 남기지 않는다
    return render();
  }
  save();
  render();
  phoneRev += 1;
  sendState();
}

// ---------- 금액 입력칸 ----------
const formatMoney = (n) => (n === null ? '' : n.toLocaleString('ko-KR'));

// 입력하는 동안 쉼표를 넣고, 중간을 고쳐도 커서가 끝으로 튀지 않게 한다.
function bindMoney(input, onChange) {
  input.oninput = () => {
    const after = input.value.slice(input.selectionEnd).replace(/\D/g, '').length;
    const amount = parseAmount(input.value);
    input.value = formatMoney(amount);
    let caret = input.value.length;
    for (let left = after; left > 0 && caret > 0; caret -= 1)
      if (/\d/.test(input.value[caret - 1])) left -= 1;
    if (input.value[caret - 1] === ',') caret -= 1;
    input.setSelectionRange(caret, caret);
    onChange?.(amount);
  };
  input.onfocus = () => input.select();
}

// ---------- 화면 ----------
function render() {
  const month = current();
  const { items } = list();
  const where = kind();
  const canEdit = !locked && (where === 'template' || editing);
  document.body.classList.toggle('locked', locked);
  for (const id of ['cash', 'card', 'received']) $(id).readOnly = locked;
  for (const node of document.querySelectorAll('[data-in]'))
    node.classList.toggle('off', !node.dataset.in.split(' ').includes(where));

  $('month').textContent = where === 'fund' ? fund().name : where === 'template' ? '고정 지출 템플릿' : monthName(month.id);
  renderSidebar();
  renderTabs();

  const money = where === 'fund' ? summarizeFund(fund()) : summarize(month);
  const spare = where === 'fund' ? money.left : money.spare;
  $('spare-label').textContent = where === 'fund' ? '남은 금액' : '여분';
  $('spare').textContent = won(spare);
  $('spare').classList.toggle('minus', spare < 0);
  $('formula').textContent = where === 'fund'
    ? `총액 ${won(money.received)} − 사용 계획 ${won(money.planned)}`
    : `현금 ${won(month.cash ?? 0)} − 지출 예정 ${won(money.total)}`;
  for (const [id, value] of [['cash', month.cash], ['card', month.card], ['received', fund()?.amount ?? null]]) {
    const text = formatMoney(value);
    if ($(id).value !== text) $(id).value = text;
  }
  $('pay').disabled = !month.card;

  const paid = items.filter((i) => i.paid).length;
  $('list-title').textContent = where === 'fund' ? '사용 계획' : '고정 지출';
  $('progress').textContent = !items.length ? ''
    : where === 'template' ? `합계 ${won(items.reduce((sum, i) => sum + i.amount, 0))}`
    : where === 'fund' ? `${paid}/${items.length} 사용함 · 잔액 ${won(money.balance)}`
    : `${paid}/${items.length} 지출함`;
  $('edit').textContent = editing ? '완료' : '편집';
  $('edit').hidden = where === 'template' || !items.length;
  $('apply').textContent = state.template.items.length ? '템플릿 가져오기' : '템플릿 만들기';
  $('add-group').hidden = !items.length;
  $('empty').hidden = items.length > 0;
  $('empty').textContent = {
    month: '아직 항목이 없어요. 템플릿에서 가져오거나 직접 추가하세요.',
    template: '매달 나가는 항목을 추가하거나, 스프레드시트에서 붙여넣으세요.',
    fund: '어디에 쓸지 계획을 추가하세요. 쓴 다음에는 체크하면 돼요.',
  }[where];
  const rows = visibleRows(items, collapsed);
  $('items').classList.toggle('grouped', Boolean(rows[0]?.group));
  $('items').replaceChildren(...rows.map((row, i) => (row.group ? groupRow(row.group, canEdit) : itemRow(row.item, i, canEdit))));
}

function itemRow(item, position, canEdit) {
  const button = el('button', { className: `item${item.paid ? ' paid' : ''}` },
    el('span', { className: 'name', textContent: item.name }));
  button.dataset.id = item.id;
  if (canEdit) {
    button.append(el('span', { className: 'amount', textContent: won(item.amount) }));
    button.append(el('span', { className: 'label', textContent: '수정' }));
    button.onclick = () => editItem(item);
    return el('li', {}, button, dragHandle(`i:${item.id}`, item.name, () => {
      const rows = visibleRows(list().items, collapsed);
      const first = rows[0].group ? 1 : 0; // 맨 위 그룹 제목보다 위로는 못 간다
      const owner = list();
      return {
        units: [...$('items').children].slice(first).map((li) => [li]),
        from: position - first,
        drop: (to) => { owner.items = moveRow(owner.items, collapsed, position, to + first); },
      };
    }));
  }
  const check = el('span', { className: 'check', textContent: item.paid ? '✓' : '' });
  check.setAttribute('aria-hidden', 'true');
  button.prepend(check);
  button.setAttribute('role', 'checkbox');
  const partly = !item.paid && spentOf(item) > 0;
  button.classList.toggle('partly', partly);
  button.setAttribute('aria-checked', partly ? 'mixed' : item.paid);
  button.disabled = locked;
  button.onclick = () => {
    item.paid = !item.paid;
    commit();
    document.querySelector(`[data-id="${item.id}"]`)?.focus({ preventScroll: true });
  };
  // 금액을 누르면 일부만 지출한 금액을 적는다. 월별 화면은 남은 금액을, 별도 자금은 계획한 금액을 보여 준다.
  const isFund = kind() === 'fund';
  const part = el('button', { className: `part${item.paid ? ' paid' : ''}`, disabled: locked, onclick: () => editSpent(item) },
    el('span', { className: 'amount', textContent: won(partly && !isFund ? leftOf(item) : item.amount) }));
  if (partly) part.append(el('span', { className: 'label', textContent: isFund ? `${won(spentOf(item))} 사용` : `${won(item.amount)} 중 ${won(spentOf(item))} 지출` }));
  part.setAttribute('aria-label', `${item.name} ${part.textContent}, ${isFund ? '사용' : '지출'}한 금액 적기`);
  return el('li', {}, button, part);
}

function editSpent(item) {
  const verb = kind() === 'fund' ? '사용' : '지출';
  const spent = moneyInput(spentOf(item) || null);
  const left = el('p', { className: 'label' });
  const preview = () => {
    const rest = item.amount - (parseAmount(spent.value) ?? 0);
    left.textContent = rest > 0 ? `남은 금액 ${won(rest)}` : rest === 0 ? `다 ${verb}했어요` : `항목 금액보다 ${won(-rest)} 많아요`;
  };
  spent.addEventListener('input', preview);
  preview();
  openForm({
    title: item.name,
    hint: `전체 금액은 ${won(item.amount)}이에요. 일부만 ${verb}했으면 지금까지 ${verb}한 금액을 적으세요.`,
    fields: [[`${verb}한 금액`, spent]], extra: left,
    onSubmit() {
      const amount = parseAmount(spent.value) ?? 0;
      if (amount > item.amount) return '항목 금액보다 많아요. 더 썼다면 편집에서 항목 금액을 먼저 고쳐 주세요.';
      setSpent(item, amount);
    },
  });
}

// 소계는 월별 화면에서는 아직 나갈 금액, 템플릿과 별도 자금에서는 전체 금액이다.
function groupRow(group, canEdit) {
  const where = kind();
  const title = group.name || '그룹 없음';
  const open = !collapsed.has(group.name);
  const paid = group.items.filter((i) => i.paid).length;
  const subtotal = group.items.reduce((sum, i) => sum + (where === 'month' ? leftOf(i) : i.amount), 0);
  const toggle = () => {
    if (open) collapsed.add(group.name);
    else collapsed.delete(group.name);
    if (!remote) try { localStorage.setItem(COLLAPSED, JSON.stringify([...collapsed])); } catch { /* 접힘 상태만 저장되지 않는다 */ }
    render();
    [...document.querySelectorAll('[data-toggle]')].find((n) => n.dataset.toggle === group.name)?.focus({ preventScroll: true });
  };
  const arrow = el('span', { className: `arrow${open ? ' open' : ''}`, textContent: '›' });
  arrow.setAttribute('aria-hidden', 'true');
  const text = [
    el('span', { className: 'name' }, title, el('span', { className: 'label', textContent: where === 'template' ? `${group.items.length}개` : `${paid}/${group.items.length}` })),
    el('span', { className: 'amount', textContent: won(subtotal) }),
  ];
  const toggler = canEdit
    ? el('button', { className: 'group-toggle', onclick: toggle }, arrow)
    : el('button', { className: 'item', onclick: toggle }, arrow, ...text);
  toggler.dataset.toggle = group.name;
  toggler.setAttribute('aria-expanded', open);
  if (!canEdit) return el('li', { className: 'group-row' }, toggler);

  toggler.setAttribute('aria-label', `${title} 접기/펼치기`);
  const edit = el('button', { className: 'item', onclick: () => editGroup(group.name) }, ...text,
    el('span', { className: 'label', textContent: group.name ? '수정' : '묶기' }));
  return el('li', { className: 'group-row' }, toggler, edit, dragHandle(`g:${group.name}`, title, () => {
    const owner = list();
    const units = [];
    for (const li of $('items').children) {
      if (li.classList.contains('group-row')) units.push([li]);
      else units.at(-1).push(li);
    }
    const from = groupItems(owner.items).findIndex((g) => g.name === group.name);
    return { units, from, drop: (to) => { owner.items = moveGroup(owner.items, from, to); } };
  }));
}

const PIN = '<svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6l-1 6 4 4v2H6v-2l4-4z"/><path d="M12 15v6"/></svg>';

const isMonth = (x) => state.months.includes(x);
const titleOf = (x) => (isMonth(x) ? monthName(x.id) : x.name);
const pinKey = (x) => (isMonth(x) ? `m:${x.id}` : `f:${state.funds.indexOf(x)}`); // 자금 id는 연결된 기기에서 바뀌므로 순서로

function openEntry(x) {
  setDrawer(false);
  if (!isMonth(x)) return show(x.id);
  index = state.months.indexOf(x);
  show('month');
}

const isOpen = (x) => (isMonth(x) ? kind() === 'month' && current() === x : view === x.id);

// 사이드바의 한 줄: 달이나 별도 자금을 열고, 고정하고, 고정한 것은 순서를 바꾼다.
function sideRow(x, position) {
  const open = el('button', { className: 'month', onclick: () => openEntry(x) },
    el('span', { textContent: titleOf(x) }),
    el('span', { className: 'label', textContent: isMonth(x) ? `여분 ${won(summarize(x).spare)}` : `남은 금액 ${won(summarizeFund(x).left)}` }));
  if (isOpen(x)) open.setAttribute('aria-current', 'page');
  const key = pinKey(x);
  const pin = el('button', { className: 'pin local-only', innerHTML: PIN });
  pin.dataset.pin = key;
  pin.setAttribute('aria-label', `${titleOf(x)} 위에 고정`);
  pin.setAttribute('aria-pressed', x.pin > 0);
  pin.onclick = () => {
    setPin(state, x, !(x.pin > 0));
    commit();
    [...document.querySelectorAll('[data-pin]')].find((n) => n.dataset.pin === key)?.focus({ preventScroll: true });
  };
  const row = el('li', {}, open, pin);
  if (position !== undefined && pinnedList(state).length > 1) {
    const handle = dragHandle(`p:${key}`, titleOf(x), () => ({
      list: $('pinned'), scroller: $('sidebar'),
      units: [...$('pinned').children].map((li) => [li]),
      from: position,
      drop: (to) => movePin(state, position, to),
    }));
    handle.classList.add('local-only');
    row.append(handle);
  }
  return row;
}

function renderSidebar() {
  const pinned = pinnedList(state);
  $('pinned-area').hidden = !pinned.length;
  $('pinned').replaceChildren(...pinned.map(sideRow));
  $('months').replaceChildren(...state.months.filter((m) => !(m.pin > 0)).reverse().map((m) => sideRow(m))); // 최근 달이 위로
  const funds = state.funds.filter((f) => !(f.pin > 0));
  $('funds').replaceChildren(...funds.map((f) => sideRow(f)));
  $('funds-empty').hidden = state.funds.length > 0;
}

// ---------- 월 목록 서랍 (좁은 화면) ----------
const wide = matchMedia('(min-width: 760px)');
function setDrawer(open) {
  const wasOpen = document.body.classList.contains('drawer-open');
  document.body.classList.toggle('drawer-open', open);
  $('content').inert = open;
  if (open) ($('sidebar').querySelector('[aria-current]') ?? $('new-month')).focus();
  else if (wasOpen) $('open-months').focus();
}
$('open-months').onclick = () => setDrawer(true);
$('backdrop').onclick = () => setDrawer(false);
$('new-month').onclick = () => { setDrawer(false); newMonth(); };
$('new-fund').onclick = () => { setDrawer(false); addFund(); };
wide.addEventListener('change', () => setDrawer(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape') setDrawer(false); });

// 고정한 달과 별도 자금만 알약으로 보인다. 순서는 사이드바에서 바꾼다.
function renderTabs() {
  const pills = pinnedList(state).map((x) => {
    const button = el('button', { textContent: isMonth(x) ? shortMonth(x.id) : x.name, onclick: () => openEntry(x) });
    if (isMonth(x)) button.setAttribute('aria-label', monthName(x.id));
    if (isOpen(x)) button.setAttribute('aria-current', 'page');
    return button;
  });
  const { scrollLeft } = $('tabs');
  $('tabs').hidden = !pills.length;
  $('tabs').replaceChildren(...pills);
  $('tabs').scrollLeft = scrollLeft;
}

// ---------- 순서 편집 ----------
// plan()은 함께 움직이는 줄 묶음(units), 시작 위치(from), 놓았을 때 할 일(drop)을 돌려준다.
function dragHandle(key, label, plan) {
  const handle = el('button', { className: 'handle', textContent: '≡' });
  handle.dataset.key = key;
  handle.setAttribute('aria-label', `${label} 순서 바꾸기, 위아래 화살표 키 사용`);
  handle.onpointerdown = (e) => { if (e.isPrimary && e.button === 0) startDrag(e, handle, plan()); };
  handle.onkeydown = (e) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step || dragging) return;
    e.preventDefault();
    const { units, from, drop } = plan();
    if (!units[from + step]) return;
    drop(from + step);
    commit();
    [...document.querySelectorAll('.handle')].find((n) => n.dataset.key === key)?.focus({ preventScroll: true });
  };
  return handle;
}

let dragging = false;

// 끄는 줄은 손을 따라가고, 나머지 줄은 옆으로 비켜서며 빈자리를 만든다. 순서는 놓을 때 한 번만 바꾼다.
// list는 줄이 든 목록, scroller는 끄는 동안 굴릴 곳(기본은 화면 전체)이다.
function startDrag(start, handle, { units, from, drop, list = $('items'), scroller = document.scrollingElement }) {
  start.preventDefault();
  if (dragging) return;
  dragging = true;
  const boxes = units.map((unit) => ({ top: unit[0].offsetTop, height: unit.reduce((sum, li) => sum + li.offsetHeight, 0) }));
  const shiftUnit = (unit, transform) => { for (const li of unit) li.style.transform = transform; };
  const { top, height } = boxes[from];
  const last = boxes.at(-1);
  const startY = start.clientY + scroller.scrollTop;
  let y = start.clientY;
  let to = from;
  let moved = false;
  let frame;

  const place = () => {
    const delta = Math.min(Math.max(y + scroller.scrollTop - startY, boxes[0].top - top), last.top + last.height - height - top);
    shiftUnit(units[from], `translateY(${delta}px)`);
    // 끄는 줄의 앞쪽 끝이 이웃 줄의 가운데를 넘으면 자리를 바꾼다.
    const passed = (box, i) => {
      const middle = box.top + box.height / 2;
      return i > from ? top + height + delta > middle : i < from && top + delta < middle;
    };
    to = from;
    boxes.forEach((box, i) => {
      const shift = passed(box, i);
      if (shift) to = i < from ? Math.min(to, i) : i;
      if (i !== from) shiftUnit(units[i], shift ? `translateY(${i > from ? -height : height}px)` : '');
    });
  };
  const follow = () => {
    if (moved && y < 80) scroller.scrollBy(0, -8);
    else if (moved && y > innerHeight - 80) scroller.scrollBy(0, 8);
    place();
    frame = requestAnimationFrame(follow);
  };
  const finish = () => {
    cancelAnimationFrame(frame);
    handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
    place();
    const between = to > from ? boxes.slice(from + 1, to + 1) : boxes.slice(to, from);
    const distance = between.reduce((sum, box) => sum + box.height, 0) * Math.sign(to - from);
    for (const li of units[from]) li.classList.add('settling');
    shiftUnit(units[from], `translateY(${distance}px)`);
    setTimeout(() => {
      dragging = false;
      list.classList.remove('sorting');
      if (to !== from) drop(to);
      commit();
    }, 180);
  };
  handle.setPointerCapture(start.pointerId);
  list.classList.add('sorting');
  for (const li of units[from]) li.classList.add('dragging');
  handle.onpointermove = (e) => { y = e.clientY; moved ||= Math.abs(y - start.clientY) > 4; };
  handle.onpointerup = handle.onpointercancel = finish;
  follow();
}

// ---------- 창 ----------
const dialog = $('dialog');
dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };

let dialogCleanup = null; // 창이 닫히거나 다른 내용으로 바뀔 때 할 정리(카메라 끄기 등)
function cleanDialog() {
  const cleanup = dialogCleanup;
  dialogCleanup = null;
  cleanup?.();
}
dialog.addEventListener('close', () => { if (!dialog.open) cleanDialog(); });

function openDialog(title, ...content) {
  cleanDialog();
  const heading = el('h2', { id: 'dialog-title', textContent: title });
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.replaceChildren(heading, ...content);
  if (!dialog.open) dialog.showModal();
}

function moneyInput(value) {
  const input = el('input', { inputMode: 'numeric', autocomplete: 'off', placeholder: '0', value: formatMoney(value) });
  bindMoney(input);
  return input;
}

// onSubmit이 문구를 돌려주면 오류로 보여주고 창을 닫지 않는다.
function openForm({ title, hint, fields, extra, submit = '저장', onSubmit, onDelete, deleteLabel = '삭제' }) {
  const error = el('p', { className: 'error', hidden: true });
  error.setAttribute('role', 'alert');
  const buttons = el('div', { className: 'buttons' });
  if (onDelete) {
    buttons.append(el('button', {
      type: 'button', className: 'danger', textContent: deleteLabel,
      onclick: () => { if (onDelete()) { dialog.close(); commit(); } },
    }));
  }
  buttons.append(
    el('button', { type: 'button', textContent: '취소', onclick: () => dialog.close() }),
    el('button', { className: 'primary', textContent: submit }));
  const form = el('form', {},
    ...(hint ? [el('p', { className: 'label', textContent: hint })] : []),
    ...fields.map(([label, input]) => el('label', {}, label, input)), ...(extra ? [extra] : []), error, buttons);
  form.onsubmit = (e) => {
    e.preventDefault();
    const message = onSubmit();
    if (message) {
      error.textContent = message;
      error.hidden = false;
      return;
    }
    dialog.close();
    commit();
  };
  openDialog(title, form);
  fields[0][1].focus();
}

function editItem(item) {
  const owner = list();
  const where = { template: '템플릿', fund: fund()?.name, month: monthName(current().id) }[kind()];
  const name = el('input', { value: item?.name ?? '', autocomplete: 'off', maxLength: 40 });
  const amount = moneyInput(item?.amount ?? null);
  const names = groupItems(owner.items).map((g) => g.name).filter(Boolean);
  const group = el('select', {}, ...['', ...names].map((value) => el('option', { value, textContent: value || '그룹 없음' })));
  group.value = item?.group ?? '';
  openForm({
    title: item ? '항목 수정' : '항목 추가',
    fields: [['이름', name], ['금액', amount], ...(names.length ? [['그룹', group]] : [])],
    onSubmit() {
      const next = { name: name.value.trim(), amount: parseAmount(amount.value), group: group.value };
      if (!next.name) return '이름을 입력해 주세요.';
      if (next.amount === null) return '금액을 입력해 주세요.';
      if (item) {
        Object.assign(item, { name: next.name, group: next.group });
        setAmount(item, next.amount);
      } else owner.items.push({ id: newId(), ...next, paid: false, spent: 0 });
    },
    onDelete: item && (() => {
      if (!confirm(`'${item.name}' 항목을 ${where}에서 삭제할까요?`)) return false;
      owner.items = owner.items.filter((i) => i !== item);
      if (!owner.items.length) editing = false;
      return true;
    }),
  });
}

bindMoney($('cash'), (amount) => { current().cash = amount; commit(); });
bindMoney($('card'), (amount) => { current().card = amount; commit(); });
bindMoney($('received'), (amount) => { fund().amount = amount; commit(); });
for (const key of ['cash', 'card', 'received']) {
  $(key).onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
}
// 이름을 정하고 넣을 항목을 한꺼번에 고른다. from이 ''이면 새 그룹.
function editGroup(from = '') {
  const { items } = list();
  const name = el('input', { value: from, autocomplete: 'off', maxLength: 20, placeholder: '예: 저축' });
  const boxes = items.map((item) => ({ item, box: el('input', { type: 'checkbox', checked: from !== '' && item.group === from }) }));
  const choices = el('fieldset', { className: 'choices' }, el('legend', { textContent: '넣을 항목' }),
    ...boxes.map(({ item, box }) => el('label', {}, box, el('span', { className: 'name', textContent: item.name }),
      el('span', { className: 'label', textContent: item.group && item.group !== from ? item.group : '' }))));
  openForm({
    title: from ? '그룹 수정' : '그룹 만들기',
    fields: [['그룹 이름', name]],
    extra: choices,
    onSubmit() {
      const next = name.value.trim();
      if (!next) return '그룹 이름을 입력해 주세요.';
      if (next !== from && items.some((i) => i.group === next)) return '같은 이름의 그룹이 있어요.';
      if (!boxes.some(({ box }) => box.checked)) return '넣을 항목을 하나 이상 골라 주세요.';
      for (const { item, box } of boxes) {
        if (box.checked) item.group = next;
        else if (from && item.group === from) item.group = '';
      }
    },
    deleteLabel: '그룹 해제',
    onDelete: from && (() => {
      for (const item of items) if (item.group === from) item.group = '';
      return true;
    }),
  });
}

$('add-group').onclick = () => editGroup();
$('add').onclick = () => editItem(null);
$('back').onclick = () => show('month');
$('edit').onclick = () => {
  editing = !editing;
  render();
};
$('apply').onclick = () => {
  if (!state.template.items.length) return show('template');
  if (current().items.length && !confirm('템플릿을 가져올까요? 금액, 그룹, 순서를 템플릿대로 맞춰요. 체크와 이 달에만 있는 항목은 그대로 남아요.')) return;
  applyTemplate(current(), state.template);
  commit();
};


$('pay').onclick = () => {
  const month = current();
  const input = moneyInput(month.card);
  openForm({
    title: '카드 즉시결제', hint: '현금과 카드 누적액이 함께 줄어요. 여분은 그대로예요.',
    fields: [['결제할 금액', input]], submit: '결제 반영',
    onSubmit: () => payCard(month, parseAmount(input.value)),
  });
};

$('paste').onclick = () => {
  const area = el('textarea', { placeholder: '보험\t₩100,000' });
  openForm({
    title: '시트에서 붙여넣기', hint: '이름과 금액 칸을 복사해 붙여넣으세요. 같은 이름은 금액만 바뀌어요.',
    fields: [['복사한 내용', area]], submit: '가져오기',
    onSubmit() {
      const { items } = parseSheet(area.value);
      if (!items.length) return '이름과 금액이 있는 줄을 찾지 못했어요.';
      mergeItems(list(), items);
    },
  });
};

// ---------- 메뉴 ----------
function themePicker() {
  const saved = localStorage.getItem('budget-theme') || '';
  const buttons = [['', '시스템'], ['light', '라이트'], ['dark', '다크']].map(([mode, textContent]) => {
    const button = el('button', { textContent });
    button.setAttribute('aria-pressed', mode === saved);
    button.onclick = () => {
      localStorage.setItem('budget-theme', mode);
      window.applyTheme(mode);
      for (const b of buttons) b.setAttribute('aria-pressed', b === button);
    };
    return button;
  });
  const group = el('div', { className: 'segments' }, ...buttons);
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', '화면 모드');
  return group;
}

$('menu').onclick = () => {
  const entry = (textContent, onclick, className = '') => el('button', { textContent, onclick, className });
  const backup = remote ? [entry('닫기', () => dialog.close())] : [
    entry(isPhone ? '컴퓨터에서 보기' : '휴대폰 기록 보기', openPairing),
    entry('백업 파일 내보내기', exportBackup),
    entry('백업 파일 불러오기', () => { dialog.close(); $('file').click(); }),
    entry('닫기', () => dialog.close()),
  ];
  const entries = fund()
    ? [entry('이름 바꾸기', renameTab), entry(`${fund().name} 삭제`, deleteFund, 'danger')]
    : [entry('고정 지출 템플릿', () => show('template')),
      ...(state.months.length > 1 ? [entry(`${monthName(current().id)} 삭제`, deleteMonth, 'danger')] : [])];
  openDialog('메뉴', el('div', { className: 'menu' }, themePicker(), ...entries, ...backup));
};

function newMonth() {
  const suggested = followingMonth(state.months.at(-1).id);
  const [year, month] = suggested.split('-').map(Number);
  const thisYear = new Date().getFullYear();
  const pick = (from, to, unit, value) => {
    const select = el('select');
    for (let n = from; n <= to; n += 1) select.append(el('option', { value: n, textContent: `${n}${unit}` }));
    select.value = value;
    return select;
  };
  const years = pick(Math.min(thisYear, year) - 5, Math.max(thisYear, year) + 5, '년', year);
  const months = pick(1, 12, '월', month);
  openForm({
    title: '새 달 만들기',
    hint: state.template.items.length ? '고정 지출은 템플릿에서 가져와요. 이미 있는 달을 고르면 그 달로 이동해요.' : '템플릿이 비어 있어서 고정 지출 없이 만들어져요.',
    fields: [['연도', years], ['월', months]], submit: '만들기',
    onSubmit() {
      const id = `${years.value}-${months.value.padStart(2, '0')}`;
      if (!state.months.some((m) => m.id === id)) {
        const added = createMonth(state.months, state.template, id);
        state.months.push(added);
        setPin(state, added, true); // 새 달은 바로 알약으로 보이게 고정한다
        state.months.sort((a, b) => a.id.localeCompare(b.id));
      }
      index = state.months.findIndex((m) => m.id === id);
      view = 'month';
      editing = false;
    },
  });
}

function nameForm(title, value, onSave) {
  const name = el('input', { value, autocomplete: 'off', maxLength: 20, placeholder: '예: 휴가비' });
  openForm({
    title,
    fields: [['이름', name]],
    onSubmit() {
      const text = name.value.trim();
      if (!text) return '이름을 입력해 주세요.';
      onSave(text);
    },
  });
}

function renameTab() {
  const target = fund();
  nameForm('이름 바꾸기', target.name, (text) => { target.name = text; });
}

// 새 별도 자금은 바로 알약으로 보이게 고정한다.
function addFund() {
  nameForm('별도 자금 추가', '', (text) => {
    const added = newFund(text);
    state.funds.push(added);
    setPin(state, added, true);
    view = added.id;
    editing = false;
  });
}

function deleteFund() {
  const target = fund();
  if (!confirm(`'${target.name}'의 총액과 사용 계획을 모두 삭제할까요? 되돌릴 수 없어요.`)) return;
  state.funds = state.funds.filter((f) => f !== target);
  show('month');
  commit();
}

function deleteMonth() {
  if (!confirm(`${monthName(current().id)} 기록을 삭제할까요? 되돌릴 수 없어요.`)) return;
  state.months.splice(index, 1);
  index = Math.min(index, state.months.length - 1);
  editing = false;
  dialog.close();
  commit();
}

async function exportBackup() {
  const date = new Date().toLocaleDateString('sv-SE');
  const name = '예산관리.xlsx'; // 늘 같은 이름이라 저장할 때 이전 백업을 대치할 수 있다. 날짜는 요약 시트에 있다
  const file = new File([exportXlsx(state, date)], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  dialog.close();
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

$('file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data = null;
  let skipped = [];
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) { // zip으로 시작하면 엑셀, 아니면 예전 백업(json)
      const read = await importXlsx(bytes);
      data = validate(read.state);
      skipped = read.skipped;
    } else data = validate(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (error) {
    if (error instanceof BackupError) return alert(error.message);
  }
  if (!data) return alert('이 앱의 백업 파일이 아니에요.');
  const found = `${data.months.length}개월 기록${data.funds.length ? `, 별도 자금 ${data.funds.length}개` : ''}`;
  const ignored = skipped.length ? ` 알아보지 못한 시트(${skipped.join(', ')})는 빠져요.` : '';
  if (!confirm(`백업 파일을 불러올까요? (${found})${ignored} 지금 앱에 있는 내용은 모두 바뀌어요.`)) return;
  replaceState(data);
  commit();
};

// ---------- 컴퓨터에서 휴대폰 기록 보기 ----------
// 컴퓨터가 QR을 띄우고 휴대폰 앱이 찍는다. 기록은 휴대폰에만 있고 컴퓨터는 받아서 보여 주기만 한다.
const isPhone = matchMedia('(pointer: coarse)').matches;
const socketBase = location.origin.replace(/^http/, 'ws');
const LINK_TEXT = {
  phone: { connecting: '컴퓨터에 연결하는 중이에요', waiting: '컴퓨터를 기다리는 중이에요', linked: '컴퓨터와 연결됐어요. 이 화면을 켜 두세요' },
  viewer: { connecting: '다시 연결하는 중이에요', waiting: '휴대폰 연결이 끊겼어요. 앱을 열어도 이어지지 않으면 연결을 끊고 QR을 다시 찍어 주세요', linked: '휴대폰과 연결됐어요. 고치면 휴대폰에 저장돼요', stalled: '휴대폰에 아직 저장되지 않았어요. 휴대폰에서 앱을 켜 주세요',
    outdated: '휴대폰 앱이 예전 버전이라 보기만 돼요. 휴대폰에서 앱을 완전히 껐다 켠 뒤 다시 연결해 주세요' },
};
let pair = null; // 지금 열린 연결
let pairRole = null;
let wakeLock = null;

function setLinkBar(status) {
  $('link-bar').hidden = !status;
  $('link-text').textContent = status ? LINK_TEXT[pairRole][status] : '';
}

async function keepAwake() {
  if (pairRole !== 'phone' || document.hidden) return;
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (pairRole === 'phone') wakeLock = lock;
    else lock?.release();
  } catch { /* 지원하지 않으면 화면이 저절로 꺼질 수 있다 */ }
}

function endPair(message) {
  pair?.close();
  pair = null;
  pairRole = null;
  wakeLock?.release();
  wakeLock = null;
  setLinkBar(null);
  clearTimeout(stallTimer);
  stallTimer = null;
  pending = null;
  locked = false;
  if (remote) {
    remote = false;
    replaceState(load());
  }
  if (message) alert(message);
}

$('link-end').onclick = () => {
  if (pending && !confirm('휴대폰에 저장되지 않은 수정이 있어요. 그래도 연결을 끊을까요?')) return;
  pair?.send({ type: 'end' });
  endPair();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !pair) return;
  pair.wake();
  keepAwake();
});

// 컴퓨터: QR을 띄우고 기다린다
async function showPair() {
  const { default: encodeQR } = await import('./vendor/qr/index.js');
  endPair();
  const code = newPair();
  const picture = el('div', { className: 'qr' }, el('p', { textContent: 'QR을 준비하고 있어요…' }));
  // 서버에 접속하기 전에 QR을 보여 주면, 휴대폰이 먼저 들어와 연결에 실패할 수 있다.
  const showCode = () => {
    if (picture.querySelector('svg')) return;
    picture.innerHTML = encodeQR(pairLink(code, location.origin), 'svg', { ecc: 'medium', border: 2 });
    picture.setAttribute('role', 'img');
    picture.setAttribute('aria-label', '연결용 QR 코드');
  };
  openDialog('휴대폰 기록 보기',
    el('p', { className: 'label', textContent: '휴대폰의 예산관리 앱에서 ⋯ 메뉴의 ‘컴퓨터에서 보기’를 누르고 이 QR을 찍으세요. 휴대폰 기본 카메라로는 연결되지 않아요.' }),
    picture,
    el('div', { className: 'buttons' }, el('button', { textContent: '취소', onclick: () => dialog.close() })));
  dialogCleanup = () => { if (!remote) endPair(); };
  pairRole = 'viewer';
  pair = openPair(code, 'viewer', socketBase, {
    onStatus(status) {
      viewerStatus = status;
      if (status === 'waiting') showCode();
      if (remote) updateLock();
    },
    onMessage(message) {
      if (message.type === 'end') return endPair('휴대폰에서 연결을 끊었어요.');
      if (message.type === 'saved') return onSaved(message.seq);
      if (message.type === 'state') whenIdle(() => onPhoneState(message));
    },
    onEnd() {
      const wasRemote = remote;
      endPair();
      dialog.close();
      alert(wasRemote ? '연결 시간이 끝났어요. 다시 연결해 주세요.' : 'QR 시간이 끝났어요. 다시 열어 주세요.');
    },
  });
}

// ----- 두 기기의 기록 맞추기 -----
// 기준은 언제나 휴대폰이다. 휴대폰은 스스로 고칠 때마다 phoneRev를 올려 기록과 함께 보내고,
// 컴퓨터는 고친 기록 전체를 자기가 아는 rev와 함께 보낸다. rev가 다르면 휴대폰이 그 사이 고친 것이므로 받지 않는다.
let phoneRev = 0; // 휴대폰: 스스로 고친 횟수
let savedSeq = 0; // 휴대폰: 마지막으로 저장한 컴퓨터의 수정 번호
let baseRev = 0; // 컴퓨터: 지금 보고 있는 기록의 rev
let editSeq = 0; // 컴퓨터: 수정 번호
let pending = null; // 컴퓨터: 아직 휴대폰에 저장됐다는 답을 받지 못한 수정
let stallTimer = null;
let viewerStatus = 'connecting';

// 항목을 끌어 옮기는 중에는 끝날 때까지 기다린다
function whenIdle(work) {
  const session = pair;
  if (dragging) setTimeout(() => { if (pair === session) whenIdle(work); }, 100);
  else work();
}

function sendState(rejected) {
  if (pairRole === 'phone') pair?.send({ type: 'state', state, rev: phoneRev, saved: savedSeq, rejected });
}

function onEdit({ state: next, base, seq }) {
  const data = base === phoneRev && validate(next);
  if (!data) return sendState(seq);
  mergeState(data);
  if (!save()) return; // 답하지 않으면 컴퓨터가 저장되지 않았다고 알린다
  savedSeq = seq;
  pair?.send({ type: 'saved', seq });
}

function updateLock(stalled = false) {
  const outdated = baseRev === undefined; // rev를 보내지 않는 예전 앱은 수정을 받지 못한다
  locked = stalled || outdated || viewerStatus !== 'linked';
  setLinkBar(viewerStatus !== 'linked' ? viewerStatus : outdated ? 'outdated' : stalled ? 'stalled' : 'linked');
  render();
}

function waitForSave() {
  clearTimeout(stallTimer);
  stallTimer = setTimeout(() => updateLock(true), 5000);
}

function sendEdit() {
  editSeq += 1;
  pending = { type: 'edit', state: structuredClone(state), base: baseRev, seq: editSeq };
  pair?.send(pending);
  if (!stallTimer) waitForSave();
}

function clearPending() {
  pending = null;
  clearTimeout(stallTimer);
  stallTimer = null;
}

function onSaved(seq) {
  if (!pending) return;
  if (seq >= pending.seq) clearPending();
  else waitForSave();
  if (locked) updateLock();
}

function onPhoneState({ state: next, rev, saved, rejected }) {
  const data = validate(next);
  if (!data) return;
  if (!remote) {
    remote = true;
    baseRev = rev;
    clearPending();
    replaceState(data);
    return updateLock();
  }
  if (pending && saved < pending.seq && rev === baseRev && rejected !== pending.seq) {
    // 끊긴 사이 전해지지 않은 수정이다. 휴대폰은 그대로이니 다시 보낸다.
    pair.send(pending);
    waitForSave();
    return;
  }
  const lost = pending && saved < pending.seq;
  clearPending();
  baseRev = rev;
  mergeState(data);
  updateLock();
  if (lost) alert('휴대폰에서 먼저 고친 내용이 있어서, 방금 컴퓨터에서 고친 것은 저장되지 않았어요. 다시 고쳐 주세요.');
}

addEventListener('beforeunload', (e) => { if (pending) e.preventDefault(); });

// 휴대폰: 카메라로 QR을 찍는다
async function scanPair() {
  const video = el('video', { muted: true, playsInline: true, className: 'camera' });
  const note = el('p', { className: 'label', textContent: '컴퓨터에서 같은 주소를 열고 ⋯ 메뉴의 ‘휴대폰 기록 보기’를 누르면 QR이 나와요. 연결하면 컴퓨터에서 보고 고칠 수 있어요.' });
  note.setAttribute('role', 'status');
  openDialog('컴퓨터에서 보기', note, video,
    el('div', { className: 'buttons' }, el('button', { textContent: '취소', onclick: () => dialog.close() })));
  let stream = null;
  let active = true;
  dialogCleanup = () => {
    active = false;
    stream?.getTracks().forEach((track) => track.stop());
  };
  try {
    const [{ default: decodeQR }, camera] = await Promise.all([
      import('./vendor/qr/decode.js'),
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }),
    ]);
    stream = camera;
    if (!active) return camera.getTracks().forEach((track) => track.stop());
    video.srcObject = camera;
    await video.play();
    const canvas = el('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    while (active) {
      const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight, 1));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      let text = null;
      if (canvas.width) {
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        try { text = decodeQR(context.getImageData(0, 0, canvas.width, canvas.height)); } catch { /* 아직 QR이 보이지 않는다 */ }
      }
      const code = text && parsePairLink(text, location.origin);
      if (code) {
        cleanDialog(); // 닫힘 이벤트를 기다리지 않고 카메라를 바로 끈다
        dialog.close();
        return sharePhone(code);
      }
      if (text) note.textContent = '이 앱의 QR이 아니에요. 컴퓨터에서도 같은 주소를 열었는지 확인해 주세요.';
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  } catch {
    if (active) note.textContent = '카메라를 켜지 못했어요. 카메라 권한을 허용했는지 확인해 주세요.';
  }
}

function sharePhone(code) {
  endPair();
  pairRole = 'phone';
  phoneRev = 0;
  savedSeq = 0;
  setLinkBar('connecting');
  pair = openPair(code, 'phone', socketBase, {
    onStatus: setLinkBar,
    onJoin: () => sendState(),
    onMessage(message) {
      if (message.type === 'end') return endPair('컴퓨터에서 연결을 끊었어요.');
      if (message.type === 'edit') whenIdle(() => onEdit(message));
    },
    onEnd: (reason) => endPair(reason === 'taken' ? '이미 다른 휴대폰이 연결한 QR이에요.' : 'QR 시간이 끝났어요. 컴퓨터에서 다시 열어 주세요.'),
  });
  keepAwake();
}

// 기본 카메라로 QR을 찍으면 브라우저 탭이 열린다. 기록은 홈 화면 앱에 있으므로 앱에서 찍도록 안내한다.
if (location.hash.startsWith('#pair=')) {
  history.replaceState(null, '', location.pathname);
  openDialog('앱에서 찍어 주세요',
    el('p', { textContent: '기록은 홈 화면의 예산관리 앱에 있어요. 앱을 열고 ⋯ 메뉴의 ‘컴퓨터에서 보기’로 QR을 찍어 주세요.' }),
    el('div', { className: 'buttons' }, el('button', { className: 'primary', textContent: '확인', onclick: () => dialog.close() })));
}

// ---------- 새 버전 ----------
// 홈 화면 앱은 며칠씩 켜진 채로 남아 있어서, 다시 열 때와 연결하기 전에 새 버전이 있으면 새로 고친다.
const RESUME = 'budget-open-pairing';
const fetchVersion = async () => {
  try {
    const response = await fetch('/api/version', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    return response.ok ? await response.text() : null;
  } catch { return null; } // 인터넷이 안 되면 지금 버전을 그대로 쓴다
};
const loadedVersion = fetchVersion();
async function hasUpdate() {
  const [loaded, latest] = await Promise.all([loadedVersion, fetchVersion()]);
  return Boolean(loaded && latest && loaded !== latest);
}

document.addEventListener('visibilitychange', async () => {
  if (document.hidden || pair || !(await hasUpdate())) return;
  if (!pair && !dialog.open && !dragging) location.reload();
});

async function openPairing() {
  if (await hasUpdate()) {
    sessionStorage.setItem(RESUME, '1');
    location.reload();
  } else if (isPhone) scanPair();
  else showPair();
}
if (sessionStorage.getItem(RESUME)) {
  sessionStorage.removeItem(RESUME);
  if (isPhone) scanPair();
  else showPair();
}

// ---------- 설치 ----------
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = isIOSDevice(navigator.userAgent, navigator.maxTouchPoints);
const toChrome = !standalone && needsChrome(navigator.userAgent, navigator.maxTouchPoints);

const SHARE = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 10H5v11h14V10h-2"/></svg>';
const PLUS = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';

function showInstallSteps() {
  openDialog('홈 화면에 추가하기',
    el('ol', { className: 'steps' },
      el('li', { innerHTML: `브라우저의 공유 버튼을 누르세요.${SHARE}` }),
      el('li', { innerHTML: `목록에서 ‘홈 화면에 추가’를 누르세요.${PLUS}` }),
      el('li', { textContent: '이제부터 홈 화면의 ‘예산관리’ 아이콘으로 여세요.' })),
    el('div', { className: 'buttons' },
      el('button', { className: 'primary', textContent: '확인', onclick: () => dialog.close() })));
}

// 크롬이 없거나 앱이 막으면 아무 일도 일어나지 않으므로, 다른 방법도 함께 보여 준다.
function openInChrome() {
  const href = `${location.origin}/`;
  const external = kakaoExternalLink(href, navigator.userAgent);
  const copy = el('button', { textContent: '주소 복사', onclick: async () => {
    try {
      await navigator.clipboard.writeText(href);
      copy.textContent = '복사했어요';
    } catch { copy.textContent = '복사하지 못했어요'; }
  } });
  openDialog('크롬으로 여는 중이에요',
    el('p', { textContent: `크롬이 열리지 않으면 ${external ? '기본 브라우저로 열거나, ' : ''}주소를 복사해 크롬${isIOS ? '이나 사파리' : ''}에 붙여넣어 주세요.` }),
    el('p', { className: 'address', textContent: href }),
    el('div', { className: 'buttons' },
      copy,
      external
        ? el('button', { className: 'primary', textContent: '기본 브라우저', onclick: () => { location.href = external; } })
        : el('button', { className: 'primary', textContent: '확인', onclick: () => dialog.close() })));
  location.href = chromeLink(href, isIOS);
}

// 브라우저로만 쓰려는 사람은 안내를 접어 둘 수 있다. 접은 상태는 다음에 열 때도 이어진다.
const INSTALL_FOLDED = 'budget-install-folded';
try { $('install-more').open = !localStorage.getItem(INSTALL_FOLDED); } catch { /* 펼친 상태로 시작 */ }
$('install-more').ontoggle = () => {
  try {
    if ($('install-more').open) localStorage.removeItem(INSTALL_FOLDED);
    else localStorage.setItem(INSTALL_FOLDED, '1');
  } catch { /* 접힘 상태만 저장되지 않는다 */ }
};

const WHY_INSTALL = `앱으로 추가해야 기록이 이 ${isPhone ? '휴대폰' : '컴퓨터'}에 안전하게 저장돼요. 브라우저에서만 쓰면 기록이 지워질 수 있어요.`;
function showInstall(title, text, label, onclick) {
  $('install').hidden = false;
  $('install-title').textContent = title;
  $('install-text').textContent = text;
  $('install-btn').textContent = label;
  $('install-btn').onclick = onclick;
}

if (toChrome) {
  showInstall('크롬에서 열어 홈 화면에 추가해 주세요.',
    `${WHY_INSTALL}\n여기에 입력한 내용은 크롬으로 옮겨지지 않아요.`, '크롬으로 열기', openInChrome);
} else if (!standalone && isIOS) {
  showInstall('홈 화면에 추가한 앱에서 사용해 주세요.',
    `${WHY_INSTALL}\n여기에 입력한 내용은 앱으로 옮겨지지 않아요.`, '설치 방법 보기', showInstallSteps);
}
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  if (toChrome) return;
  showInstall('홈 화면에 앱으로 추가해 주세요.', WHY_INSTALL, '설치하기', () => { $('install').hidden = true; e.prompt(); });
});

// 같은 앱이 두 곳에 열려 있을 때 오래된 내용으로 덮어쓰지 않게 한다.
addEventListener('storage', (e) => {
  if (remote || e.key !== KEY || !e.newValue) return;
  replaceState(load());
});

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
render();
