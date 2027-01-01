import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/logic.js';

const month = () => ({ id: '2026-12', cash: 1000, card: 200, items: [
  { id: 'a', name: '월세', amount: 300, paid: false },
  { id: 'b', name: '보험', amount: 100, paid: false },
] });

test('체크하면 총액이 줄고 여분이 늘어난다', () => {
  const m = month();
  assert.deepEqual(L.summarize(m), { unpaid: 400, total: 600, spare: 400 });
  m.items[0].paid = true;
  assert.deepEqual(L.summarize(m), { unpaid: 100, total: 300, spare: 700 });
});

test('즉시결제는 여분을 바꾸지 않는다', () => {
  const m = month();
  const before = L.summarize(m).spare;
  assert.equal(L.payCard(m, 150), null);
  assert.deepEqual([m.cash, m.card, L.summarize(m).spare], [850, 50, before]);
  assert.ok(L.payCard(m, 51));
  assert.equal(m.card, 50);
});

test('새 달은 지난달이 아니라 템플릿을 복제한다', () => {
  const m = month();
  m.items[0].paid = true;
  const template = { items: [{ id: 't', name: '월세', amount: 350 }] };
  const n = L.createMonth([m], template, '2027-01');
  assert.equal(n.id, '2027-01');
  assert.deepEqual([n.cash, n.card], [1000, 200]);
  assert.deepEqual(n.items.map((i) => [i.name, i.amount, i.paid]), [['월세', 350, false]]);
  n.items[0].amount = 999;
  assert.deepEqual([template.items[0].amount, m.items[0].amount], [350, 300]);
});

test('지정한 달은 바로 앞선 달의 현금과 카드를 이어받는다', () => {
  const later = { ...month(), id: '2027-03', cash: 5, card: 6 };
  const make = (id) => { const n = L.createMonth([month(), later], { items: [] }, id); return [n.id, n.cash, n.card]; };
  assert.deepEqual(make('2027-01'), ['2027-01', 1000, 200]);
  assert.deepEqual(make('2027-05'), ['2027-05', 5, 6]);
  assert.deepEqual(make('2026-01'), ['2026-01', null, null]);
});

test('별도 자금은 체크해도 남은 금액이 변하지 않고 잔액만 준다', () => {
  const f = { ...L.newFund('휴가비'), amount: 1000, items: month().items };
  assert.deepEqual(L.summarizeFund(f), { received: 1000, planned: 400, left: 600, balance: 1000 });
  f.items[0].paid = true;
  assert.deepEqual(L.summarizeFund(f), { received: 1000, planned: 400, left: 600, balance: 700 });
});

test('별도 자금은 미리 만들지 않고, 있으면 보존한다', () => {
  const old = L.validate({ version: 1, months: [month()] });
  assert.deepEqual(old.funds, []);
  old.funds.push({ ...L.newFund('휴가비'), amount: 700 });
  assert.equal(L.validate(JSON.parse(JSON.stringify(old))).funds[0].amount, 700);
  assert.equal(L.validate({ version: 1, months: [month()], funds: [{ name: 'x', amount: -1, items: [] }] }), null);
});

test('템플릿을 가져와도 체크와 그 달만의 항목은 남는다', () => {
  const m = month();
  m.items[0].paid = true;
  L.applyTemplate(m, { items: [{ name: '인터넷', amount: 10 }, { name: '월세', amount: 350 }] });
  assert.deepEqual(m.items.map((i) => [i.name, i.amount, i.paid]),
    [['인터넷', 10, false], ['월세', 350, true], ['보험', 100, false]]);
});

test('템플릿이 없던 저장본은 최근 달로 템플릿을 만든다', () => {
  const m = month();
  m.items[0].paid = true;
  const r = L.validate({ version: 1, months: [m] });
  assert.deepEqual(r.template.items.map((i) => [i.name, i.amount, i.paid]), [['월세', 300, false], ['보험', 100, false]]);
  assert.equal(r.months[0].items[0].paid, true);
  assert.deepEqual(L.validate({ version: 1, template: { items: [] }, months: [m] }).template.items, []);
  assert.equal(L.validate({ version: 1, template: null, months: [m] }), null);
});

test('시트 붙여넣기: 제목·합계 줄은 빼고 읽는다', () => {
  const r = L.parseSheet('현금\t총액\t여분\n\t₩30,000\t-₩30,000\n\t\t\n종류\t금액\t\n보험\t₩10,000\t\n여행 적금 - 가족\t₩20,000\t\n카드 누적액\t\t');
  assert.deepEqual(r, { items: [{ name: '보험', amount: 10000 }, { name: '여행 적금 - 가족', amount: 20000 }], card: null });
  assert.deepEqual(L.parseSheet('간식 비용 3,000원\n카드 누적액 ₩7,000'), { items: [{ name: '간식 비용', amount: 3000 }], card: 7000 });
});

test('같은 이름을 다시 붙여넣으면 금액만 바뀐다', () => {
  const m = month();
  m.items[0].paid = true;
  L.mergeItems(m, [{ name: '월세', amount: 350 }, { name: '인터넷', amount: 10 }]);
  assert.equal(m.items.length, 3);
  assert.deepEqual([m.items[0].amount, m.items[0].paid], [350, true]);
});

test('백업은 그대로 복원되고 잘못된 파일은 거부한다', () => {
  const r = L.validate(JSON.parse(JSON.stringify({ version: 1, months: [month()] })));
  assert.deepEqual(L.summarize(r.months[0]), L.summarize(month()));
  for (const bad of [null, {}, { version: 1, months: [] }, { version: 1, months: [{ ...month(), cash: '1' }] }])
    assert.equal(L.validate(bad), null);
});

const grouped = () => [['a', '주거'], ['b', '저축'], ['c', '주거'], ['d', '']].map(([name, group]) => ({ name, group, amount: 1 }));
const shape = (items) => items.map((i) => i.name + i.group).join(' ');

test('그룹별로 모으고, 그룹이 없으면 제목 줄을 만들지 않는다', () => {
  assert.deepEqual(L.groupItems(grouped()).map((g) => [g.name, g.items.length]), [['주거', 2], ['저축', 1], ['', 1]]);
  assert.equal(L.visibleRows(grouped(), new Set()).length, 7);
  assert.equal(L.visibleRows(grouped(), new Set(['주거'])).length, 5);
  assert.equal(L.visibleRows([{ name: 'x', group: '' }], new Set()).length, 1);
});

test('항목을 다른 그룹으로 끌면 그룹이 바뀌고, 접힌 그룹의 항목은 보존된다', () => {
  // 줄: [주거] a c [저축] b [없음] d
  assert.equal(shape(L.moveRow(grouped(), new Set(), 1, 3)), 'c주거 a저축 b저축 d');
  // 저축이 접힘: [주거] a c [저축] [없음] d
  assert.equal(shape(L.moveRow(grouped(), new Set(['저축']), 1, 3)), 'c주거 b저축 a저축 d');
  assert.equal(shape(L.moveGroup(grouped(), 0, 1)), 'b저축 a주거 c주거 d');
});

test('그룹은 템플릿과 백업에서 이어진다', () => {
  const m = month();
  L.applyTemplate(m, { items: [{ name: '월세', amount: 300, group: '주거' }] });
  assert.equal(m.items[0].group, '주거');
  L.applyTemplate(m, { items: [{ name: '월세', amount: 300, group: '' }] });
  assert.equal(m.items[0].group, '주거');
  const r = L.validate({ version: 1, months: [m] });
  assert.deepEqual([r.months[0].items[0].group, r.months[0].items[1].group, r.template.items[0].group], ['주거', '', '주거']);
});

test('고정한 달과 별도 자금만 순서대로 알약이 되고, 새 달에는 이어지지 않는다', () => {
  const state = L.validate({ version: 1, months: [month(), { ...month(), id: '2026-11' }, { ...month(), id: '2027-01' }], funds: [] });
  const [nov, dec, jan] = state.months;
  const fund = L.newFund('휴가비');
  state.funds.push(fund);
  const order = () => L.pinnedList(state).map((x) => x.id.length === 7 ? x.id : x.name);
  L.setPin(state, fund, true);
  L.setPin(state, nov, true);
  L.setPin(state, jan, true);
  L.setPin(state, dec, true);
  assert.deepEqual(order(), ['2027-01', '2026-12', '2026-11', '휴가비']); // 달이 앞, 최근 달 먼저
  L.movePin(state, 3, 0);
  L.setPin(state, dec, false);
  assert.deepEqual(order(), ['휴가비', '2027-01', '2026-11']);
  assert.deepEqual(L.pinnedList(state).map((x) => x.pin), [1, 2, 3]);

  const saved = L.validate(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(L.pinnedList(saved).map((x) => x.name ?? x.id), ['휴가비', '2027-01', '2026-11']);
  assert.equal(L.createMonth(saved.months, saved.template, '2027-02').pin, 0);
});

test('순서가 생기기 전의 기록은 최근 달과 고정한 달, 별도 자금 모두의 차례로 고정한다', () => {
  const r = L.validate({ version: 1, baseName: '월급', months: [{ ...month(), pinned: true }, { ...month(), id: '2027-01', pinned: true }, { ...month(), id: '2027-02' }, { ...month(), id: '2026-11' }],
    funds: [{ name: '휴가비', amount: null, items: [] }, { name: '경조사', amount: null, items: [] }] });
  assert.deepEqual(L.pinnedList(r).map((x) => x.name ?? x.id), ['2027-02', '2027-01', '2026-12', '휴가비', '경조사']);
  assert.equal(r.months[0].pin, 0); // 고정하지 않은 이전 달
  assert.ok(!('baseName' in r) && !('pinned' in r.months[0]));
});

test('일부만 지출하면 남은 금액만 지출 예정에 들어간다', () => {
  const item = { id: 'a', name: '식비', amount: 300, group: '', paid: false };
  const m = { id: '2026-12', cash: 1000, card: 0, items: [item] };
  L.setSpent(item, 100);
  assert.deepEqual([item.paid, L.leftOf(item), L.summarize(m).spare], [false, 200, 800]);
  item.paid = true; // 체크하면 전부 지출, 풀면 이전 금액으로 돌아간다
  assert.equal(L.summarize(m).spare, 1000);
  item.paid = false;
  assert.equal(L.leftOf(item), 200);
  assert.equal(L.summarizeFund({ amount: 500, items: [item] }).balance, 400);
  assert.equal(L.validate({ version: 1, months: [m] }).months[0].items[0].spent, 100);

  L.applyTemplate(m, { items: [{ name: '식비', amount: 250, group: '' }] });
  assert.deepEqual([m.items[0].spent, m.items[0].paid], [100, false]);
  assert.equal(L.createMonth([m], { items: [{ name: '식비', amount: 250, group: '' }] }, '2027-01').items[0].spent, 0);
  L.setAmount(m.items[0], 100); // 지출한 금액까지 줄이면 다 지출한 것
  assert.equal(m.items[0].paid, true);
  L.setSpent(m.items[0], 0);
  assert.deepEqual([m.items[0].paid, m.items[0].spent], [false, 0]);
});
