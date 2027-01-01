import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { exportXlsx, importXlsx } from '../public/backup.js';
import { writeXlsx } from '../public/xlsx.js';
import { validate } from '../public/logic.js';

const item = (name, amount, group = '', paid = false, spent = 0) => ({ name, amount, group, paid, spent });
const sample = () => validate({
  version: 1, template: { items: [item('예시 월세', 500000, '주거')] },
  months: [
    { id: '2026-11', cash: null, card: 0, pin: 0, items: [] },
    { id: '2026-12', cash: 2000000, card: 350000, pin: 3, items: [item('예시 월세', 500000, '주거', true), item('=1+1 <&"\'', 7000), item('식비', 300000, '', false, 120000)] },
  ],
  funds: ['휴가/비', '휴가:비', '요약', '총액'].map((name, i) => ({ name, amount: null, pin: [1, 0, 2, 0][i], items: [item('숙소', 300000, '', true)] })),
});
const plain = (state) => JSON.parse(JSON.stringify(state, (key, value) => (key === 'id' && !/^\d{4}-/.test(value) ? undefined : value)));

test('엑셀로 내보낸 백업을 불러오면 그대로 복원된다', async () => {
  const { state, skipped } = await importXlsx(exportXlsx(sample(), '2026-12-31'));
  assert.deepEqual(plain(validate(state)), plain(sample()));
  assert.deepEqual(skipped, []);
});

test('다른 프로그램에서 고쳐 저장한 엑셀을 불러온다', async () => {
  // 압축된 파일. 12월의 현금과 항목을 고치고, 시트를 복사해 제목을 날짜(2027-01)로 바꾸고, 관계없는 시트를 더했다.
  const { state, skipped } = await importXlsx(new Uint8Array(await readFile(new URL('fixtures/edited.xlsx', import.meta.url))));
  const { months } = validate(state);
  assert.deepEqual(months.map((m) => m.id), ['2026-11', '2026-12', '2027-01']);
  assert.equal(months[1].cash, 2500000);
  assert.deepEqual(plain(months[1].items.at(-1)), item('새 항목', 45000, '', true));
  assert.deepEqual(skipped, ['메모']);
  // 고정 순서가 없던 때의 백업: 별도 자금은 모두 고정된다
  const funds = validate(state).funds;
  assert.ok(funds.length && funds.every((f) => f.pin > 0));
});

test('잘못 적은 칸과 다른 파일은 이유를 알려 준다', async () => {
  const sheet = (...rows) => ({ name: '2026년 12월', tab: 'FF000000', widths: [], merges: ['A1:B1'], rows: rows.map((r) => ({ cells: r.map((v) => ({ v })) })) });
  const read = (...rows) => importXlsx(writeXlsx([sheet(...rows)], ''));
  const head = [['2026년 12월'], ['현금', 1000], ['항목', '금액', '지출함']];
  await assert.rejects(read(...head, ['월세', '많이']), /4번째 줄: 금액/);
  await assert.rejects(read(...head, ['월세', -5]), /4번째 줄: 금액/);
  await assert.rejects(read(...head, [null, 5]), /4번째 줄: 항목 이름/);
  await assert.rejects(read(...head, ['월세', 5, '글쎄']), /4번째 줄: ‘지출함’/);
  await assert.rejects(read(...head, ['월세', 5000, 6000]), /4번째 줄: ‘지출함’에 적은 금액이/);
  await assert.rejects(read(['아무 표']), /월별 기록 시트를 찾지 못했어요/);
  await assert.rejects(importXlsx(new Uint8Array([0x50, 0x4b, 1, 2])), /읽지 못했어요/);
});
