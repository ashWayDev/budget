// 화면과 무관한 계산 로직. 금액은 모두 원 단위 정수.
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const monthId = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function followingMonth(id) {
  const [y, m] = id.split('-').map(Number);
  return monthId(new Date(y, m, 1));
}

export const BASE_NAME = 'base'; // 월별 화면 탭의 처음 이름

export const emptyMonth = (id) => ({ id, cash: null, card: null, items: [] });

// 항목에서 지출한 금액과 남은 금액. paid는 다 지출한 것이고, 일부만 지출했으면 그 금액이 spent에 있다.
// 체크했다가 풀면 이전의 일부 금액으로 돌아가도록 paid여도 spent는 지우지 않는다.
export const spentOf = (item) => (item.paid ? item.amount : Math.min(item.spent ?? 0, item.amount));
export const leftOf = (item) => item.amount - spentOf(item);

export function setSpent(item, spent) {
  item.paid = spent > 0 && spent >= item.amount;
  item.spent = item.paid ? 0 : spent;
}

// 항목의 금액을 바꾼다. 이미 지출한 금액 이하로 줄이면 다 지출한 것이 된다.
export function setAmount(item, amount) {
  item.amount = amount;
  if (!item.paid && item.spent) setSpent(item, item.spent);
}

export function summarize(month) {
  const unpaid = month.items.reduce((sum, i) => sum + leftOf(i), 0);
  const total = unpaid + (month.card ?? 0);
  return { unpaid, total, spare: (month.cash ?? 0) - total };
}

// 고정 지출은 템플릿에서 복제하고, 현금과 카드 누적액은 바로 앞선 기록에서 이어받는다.
export function createMonth(months, template, id) {
  const before = months.filter((m) => m.id < id).at(-1);
  const month = { ...emptyMonth(id), cash: before?.cash ?? null, card: before?.card ?? null };
  applyTemplate(month, template);
  return month;
}

// 금액, 그룹, 순서는 템플릿대로 맞추고, 체크와 그 달에만 있는 항목은 남긴다.
// 템플릿에서 그룹을 정하지 않은 항목은 그 달의 그룹을 유지한다.
export function applyTemplate(month, template) {
  const rest = [...month.items];
  const items = template.items.map(({ name, amount, group }) => {
    const at = rest.findIndex((i) => i.name === name);
    const same = at >= 0 ? rest.splice(at, 1)[0] : null;
    const item = { id: newId(), name, amount: 0, group: group || same?.group || '', paid: same?.paid ?? false, spent: same?.spent ?? 0 };
    setAmount(item, amount);
    return item;
  });
  month.items = [...items, ...rest];
}

// 월별 기록과 따로 관리하는 돈. 총액은 고정이므로 계획 전체를 빼고, 체크는 쓴 금액만 구분한다.
export const newFund = (name) => ({ id: newId(), name, amount: null, items: [] });

export function summarizeFund(fund) {
  const sum = (items) => items.reduce((total, i) => total + i.amount, 0);
  const received = fund.amount ?? 0;
  const planned = sum(fund.items);
  return { received, planned, left: received - planned, balance: received - fund.items.reduce((total, i) => total + spentOf(i), 0) };
}

// ---------- 그룹 ----------
// 항목마다 그룹 이름을 갖고('' = 그룹 없음), 그룹 순서는 처음 나오는 항목의 순서를 따른다.
export function groupItems(items) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.group)) groups.set(item.group, { name: item.group, items: [] });
    groups.get(item.group).items.push(item);
  }
  return [...groups.values()];
}

// 화면에 보이는 줄. 그룹이 하나도 없으면 제목 줄 없이 항목만 나온다. 접힌 그룹의 항목은 hidden에 담는다.
export function visibleRows(items, collapsed) {
  const groups = groupItems(items);
  if (groups.every((g) => g.name === '')) return items.map((item) => ({ item }));
  return groups.flatMap((group) => (collapsed.has(group.name)
    ? [{ group, hidden: group.items }]
    : [{ group, hidden: [] }, ...group.items.map((item) => ({ item }))]));
}

const move = (array, from, to) => { array.splice(to, 0, ...array.splice(from, 1)); };

export function moveGroup(items, from, to) {
  const groups = groupItems(items);
  move(groups, from, to);
  return groups.flatMap((g) => g.items);
}

// 항목 줄을 옮긴다. 다른 그룹의 제목 줄을 넘어가면 그 그룹에 속하게 된다.
export function moveRow(items, collapsed, from, to) {
  const rows = visibleRows(items, collapsed);
  move(rows, from, to);
  let name = '';
  return rows.flatMap((row) => {
    if (row.group) {
      name = row.group.name;
      return row.hidden;
    }
    row.item.group = name;
    return [row.item];
  });
}

// 즉시결제: 현금과 카드 누적액을 함께 차감. 문제가 있으면 오류 문구를 돌려준다.
export function payCard(month, amount) {
  if (!amount) return '금액을 입력해 주세요.';
  if (amount > (month.card ?? 0)) return '카드 누적액보다 많아요.';
  if (amount > (month.cash ?? 0)) return '현금보다 많아요.';
  month.card -= amount;
  month.cash -= amount;
  return null;
}

export function parseAmount(text) {
  const digits = String(text ?? '').replace(/[^\d]/g, '');
  return digits ? Number(digits.slice(0, 13)) : null;
}

const MONEY = /^[₩\\]?\s*\d[\d,]*\s*원?$/;

// 스프레드시트에서 복사한 "이름<탭>금액" 줄을 읽는다. 제목 줄과 합계 줄은 건너뛴다.
export function parseSheet(text) {
  const items = [];
  let card = null;
  for (const line of text.split(/\r?\n/)) {
    let name, money;
    if (line.includes('\t')) {
      const cells = line.split('\t').map((c) => c.trim());
      name = cells[0];
      money = cells.slice(1).find((c) => c !== '');
    } else {
      [, name, money] = line.trim().match(/^(.+?)\s+([₩\\]?\s*\d[\d,]*\s*원?)$/) ?? [];
    }
    if (!name || !money || !MONEY.test(money)) continue;
    const amount = parseAmount(money);
    if (name.replace(/\s/g, '') === '카드누적액') card = amount;
    else items.push({ name, amount });
  }
  return { items, card };
}

// 같은 이름은 금액만 바꾸고(체크 유지), 없는 이름은 추가한다.
export function mergeItems(list, items) {
  for (const { name, amount } of items) {
    const same = list.items.find((i) => i.name === name);
    if (same) setAmount(same, amount);
    else list.items.push({ id: newId(), name, amount, group: '', paid: false, spent: 0 });
  }
}

const isMoney = (v) => Number.isSafeInteger(v) && v >= 0;
const isItems = (v) => Array.isArray(v) && v.every((i) => typeof i?.name === 'string' && isMoney(i.amount));
const copyItems = (items) =>
  items.map((i) => ({ id: newId(), name: i.name, amount: i.amount, group: typeof i.group === 'string' ? i.group : '', paid: i.paid === true, spent: isMoney(i.spent) ? i.spent : 0 }));

// 저장본/백업 파일 검사. 형식이 다르면 null.
export function validate(data) {
  if (data?.version !== 1 || !Array.isArray(data.months) || !data.months.length) return null;
  const ids = new Set();
  const months = [];
  for (const m of data.months) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m?.id) || ids.has(m.id) || !isItems(m.items)) return null;
    if (![m.cash, m.card].every((v) => v === null || isMoney(v))) return null;
    ids.add(m.id);
    months.push({ id: m.id, cash: m.cash, card: m.card, pinned: m.pinned === true, items: copyItems(m.items) });
  }
  months.sort((a, b) => a.id.localeCompare(b.id));
  // 템플릿이 생기기 전의 기록은 가장 최근 달의 고정 지출을 템플릿으로 삼는다.
  const source = data.template === undefined ? months.at(-1).items : data.template?.items;
  if (!isItems(source)) return null;
  const template = { items: copyItems(source).map((i) => ({ ...i, paid: false, spent: 0 })) };
  const funds = data.funds ?? [];
  if (!Array.isArray(funds)) return null;
  if (!funds.every((f) => typeof f?.name === 'string' && (f.amount === null || isMoney(f.amount)) && isItems(f.items))) return null;
  return {
    version: 1, template, months,
    baseName: (typeof data.baseName === 'string' && data.baseName.trim()) || BASE_NAME,
    funds: funds.map((f) => ({ id: newId(), name: f.name, amount: f.amount, items: copyItems(f.items) })),
  };
}
