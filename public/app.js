import {
  BASE_NAME,
  monthId, followingMonth, emptyMonth, summarize, createMonth, applyTemplate, newFund, summarizeFund,
  payCard, parseAmount, parseSheet, mergeItems, validate, newId, groupItems, visibleRows, moveGroup, moveRow,
} from './logic.js';

const KEY = 'budget';
const $ = (id) => document.getElementById(id);
const won = (n) => `${n < 0 ? '-' : ''}₩${Math.abs(n).toLocaleString('ko-KR')}`;
const monthName = (id) => `${id.slice(0, 4)}년 ${Number(id.slice(5))}월`;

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
  return { version: 1, baseName: BASE_NAME, template: { items: [] }, months: [emptyMonth(monthId())], funds: [] };
}

let state = load();
let index = state.months.length - 1;
let editing = false;
// 접어둔 그룹 이름. 화면 설정이라 기록과 따로 저장한다.
const COLLAPSED = `${KEY}-collapsed`;
let collapsed = new Set();
try { collapsed = new Set(JSON.parse(localStorage.getItem(COLLAPSED)) ?? []); } catch { /* 모두 펼친 상태로 시작 */ }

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

// 저장소나 백업에서 통째로 바뀐 내용을 화면에 맞춘다.
function replaceState(next) {
  state = next;
  index = state.months.length - 1;
  show('month');
}

function commit() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    alert('휴대폰에 저장하지 못했어요. 저장 공간을 확인해 주세요.');
  }
  render();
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
  const canEdit = where === 'template' || editing;
  for (const node of document.querySelectorAll('[data-in]'))
    node.classList.toggle('off', !node.dataset.in.split(' ').includes(where));

  $('month').textContent = where === 'fund' ? fund().name : where === 'template' ? '고정 지출 템플릿' : monthName(month.id);
  renderMonths();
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
    el('span', { className: 'name', textContent: item.name }),
    el('span', { className: 'amount', textContent: won(item.amount) }));
  button.dataset.id = item.id;
  if (canEdit) {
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
  button.setAttribute('aria-checked', item.paid);
  button.onclick = () => {
    item.paid = !item.paid;
    commit();
    document.querySelector(`[data-id="${item.id}"]`)?.focus({ preventScroll: true });
  };
  return el('li', {}, button);
}

// 소계는 월별 화면에서는 아직 나갈 금액, 템플릿과 별도 자금에서는 전체 금액이다.
function groupRow(group, canEdit) {
  const where = kind();
  const title = group.name || '그룹 없음';
  const open = !collapsed.has(group.name);
  const paid = group.items.filter((i) => i.paid).length;
  const subtotal = group.items.reduce((sum, i) => sum + (where === 'month' && i.paid ? 0 : i.amount), 0);
  const toggle = () => {
    if (open) collapsed.add(group.name);
    else collapsed.delete(group.name);
    try { localStorage.setItem(COLLAPSED, JSON.stringify([...collapsed])); } catch { /* 접힘 상태만 저장되지 않는다 */ }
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

function renderMonths() {
  const pinned = [];
  const others = [];
  state.months.forEach((month, i) => {
    const open = el('button', { className: 'month', onclick: () => { index = i; setDrawer(false); show('month'); } },
      el('span', { textContent: monthName(month.id) }),
      el('span', { className: 'label', textContent: `여분 ${won(summarize(month).spare)}` }));
    if (i === index && kind() === 'month') open.setAttribute('aria-current', 'page');
    const pin = el('button', { className: 'pin', innerHTML: PIN });
    pin.dataset.pin = month.id;
    pin.setAttribute('aria-label', `${monthName(month.id)} 고정`);
    pin.setAttribute('aria-pressed', month.pinned === true);
    pin.onclick = () => {
      month.pinned = !month.pinned;
      commit();
      document.querySelector(`[data-pin="${month.id}"]`).focus({ preventScroll: true });
    };
    (month.pinned ? pinned : others).unshift(el('li', {}, open, pin)); // 최근 달이 위로
  });
  $('pinned-area').hidden = !pinned.length;
  $('pinned').replaceChildren(...pinned);
  $('months').replaceChildren(...others);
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
wide.addEventListener('change', () => setDrawer(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape') setDrawer(false); });

function renderTabs() {
  const tab = (textContent, id) => {
    const button = el('button', { textContent, onclick: () => show(id) });
    if (view === id) button.setAttribute('aria-current', 'page');
    return button;
  };
  const add = el('button', { textContent: '+', onclick: addFund });
  add.setAttribute('aria-label', '별도 자금 추가');
  const { scrollLeft } = $('tabs');
  $('tabs').replaceChildren(tab(state.baseName, 'month'), ...state.funds.map((f) => tab(f.name, f.id)), add);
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
    [...document.querySelectorAll('.handle')].find((n) => n.dataset.key === key)?.focus();
  };
  return handle;
}

let dragging = false;

// 끄는 줄은 손을 따라가고, 나머지 줄은 옆으로 비켜서며 빈자리를 만든다. 순서는 놓을 때 한 번만 바꾼다.
function startDrag(start, handle, { units, from, drop }) {
  start.preventDefault();
  if (dragging) return;
  dragging = true;
  const boxes = units.map((unit) => ({ top: unit[0].offsetTop, height: unit.reduce((sum, li) => sum + li.offsetHeight, 0) }));
  const shiftUnit = (unit, transform) => { for (const li of unit) li.style.transform = transform; };
  const { top, height } = boxes[from];
  const last = boxes.at(-1);
  const startY = start.clientY + scrollY;
  let y = start.clientY;
  let to = from;
  let moved = false;
  let frame;

  const place = () => {
    const delta = Math.min(Math.max(y + scrollY - startY, boxes[0].top - top), last.top + last.height - height - top);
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
    if (moved && y < 80) scrollBy(0, -8);
    else if (moved && y > innerHeight - 80) scrollBy(0, 8);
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
      $('items').classList.remove('sorting');
      if (to !== from) drop(to);
      commit();
    }, 180);
  };
  handle.setPointerCapture(start.pointerId);
  $('items').classList.add('sorting');
  for (const li of units[from]) li.classList.add('dragging');
  handle.onpointermove = (e) => { y = e.clientY; moved ||= Math.abs(y - start.clientY) > 4; };
  handle.onpointerup = handle.onpointercancel = finish;
  follow();
}

// ---------- 창 ----------
const dialog = $('dialog');
dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };

function openDialog(title, ...content) {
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
      if (item) Object.assign(item, next);
      else owner.items.push({ id: newId(), ...next, paid: false });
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
  const backup = [
    entry('백업 파일 내보내기', exportBackup),
    entry('백업 파일 불러오기', () => { dialog.close(); $('file').click(); }),
    entry('닫기', () => dialog.close()),
  ];
  const entries = fund()
    ? [entry('이름 바꾸기', renameTab), entry(`${fund().name} 삭제`, deleteFund, 'danger')]
    : [entry('고정 지출 템플릿', () => show('template')), entry(`'${state.baseName}' 이름 바꾸기`, renameTab),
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
        state.months.push(createMonth(state.months, state.template, id));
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
  nameForm('이름 바꾸기', target ? target.name : state.baseName, (text) => {
    if (target) target.name = text;
    else state.baseName = text;
  });
}

function addFund() {
  nameForm('별도 자금 추가', '', (text) => {
    const added = newFund(text);
    state.funds.push(added);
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
  const name = `budget-${new Date().toLocaleDateString('sv-SE')}.json`;
  const file = new File([JSON.stringify(state, null, 2)], name, { type: 'application/json' });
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
  try { data = validate(JSON.parse(await file.text())); } catch { /* 아래에서 안내 */ }
  if (!data) return alert('이 앱의 백업 파일이 아니에요.');
  if (!confirm(`${data.months.length}개월 기록을 불러올까요? 지금 앱에 있는 내용은 모두 바뀌어요.`)) return;
  replaceState(data);
  commit();
};

// ---------- 설치 ----------
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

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

if (!standalone && isIOS) {
  $('install').hidden = false;
  $('install-btn').textContent = '설치 방법 보기';
  $('install-btn').onclick = showInstallSteps;
}
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  $('install').hidden = false;
  $('install').querySelector('p').textContent = '홈 화면에 설치하면 앱처럼 쓸 수 있어요.';
  $('install-btn').textContent = '설치하기';
  $('install-btn').onclick = () => { $('install').hidden = true; e.prompt(); };
});

// 같은 앱이 두 곳에 열려 있을 때 오래된 내용으로 덮어쓰지 않게 한다.
addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue) return;
  replaceState(load());
});

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
render();
