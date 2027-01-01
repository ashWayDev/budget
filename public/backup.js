// 백업 엑셀의 모양. 시트 하나가 한 달, 템플릿, 별도 자금 하나씩이고 맨 앞에 요약이 있다.
// 불러올 때는 칸 위치가 아니라 '현금', '항목' 같은 이름으로 찾으므로 줄을 늘리거나 옮겨도 된다.
import { summarize, summarizeFund, groupItems, spentOf, setSpent } from './logic.js';
import { writeXlsx, readXlsx } from './xlsx.js';

const SUMMARY = '예산관리 백업';
const TEMPLATE = '고정 지출 템플릿';
const PIN = '고정 순서'; // 위에 알약으로 보이는 순서. 비우면 고정하지 않은 것
const EXPORTED = '내보낸 날';
const monthName = (id) => `${id.slice(0, 4)}년 ${Number(id.slice(5))}월`;

// ---------- 꾸미기 ----------
const GREEN = 'FF1F5F3F';
const PALE = 'FFE8F1EC';
const LINE = 'FFD9DDDA';
const font = (size, color = 'FF1C1C1A', more = '') => `<font>${more}<sz val="${size}"/><color rgb="${color}"/><name val="Arial"/><family val="2"/></font>`;
const fill = (color) => `<fill><patternFill patternType="solid"><fgColor rgb="${color}"/><bgColor indexed="64"/></patternFill></fill>`;
const FONTS = [font(11), font(17, 'FFFFFFFF', '<b/>'), font(10, 'FF6B6F6C'), font(11, 'FFFFFFFF', '<b/>'), font(12, GREEN, '<b/>'), font(11, GREEN, '<u/>')];
const FILLS = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', fill(GREEN), fill(PALE)];
const side = (name) => `<${name} style="thin"><color rgb="${LINE}"/></${name}>`;
// [이름, 글꼴, 채우기, 테두리, 숫자 형식, 가로 맞춤]
const STYLES = [
  ['plain', 0, 0, 0, 0, ''], ['title', 1, 2, 0, 0, 'left'], ['note', 2, 0, 0, 0, 'left'],
  ['head', 3, 2, 1, 0, 'left'], ['headRight', 3, 2, 1, 0, 'right'], ['headCenter', 3, 2, 1, 0, 'center'],
  ['label', 0, 3, 1, 0, 'left'], ['text', 0, 0, 1, 49, 'left'], ['money', 0, 0, 1, 164, 'right'], ['mark', 0, 0, 1, 164, 'center'],
  ['sum', 0, 3, 1, 164, 'right'], ['totalLabel', 4, 3, 1, 0, 'left'], ['total', 4, 3, 1, 164, 'right'],
  ['link', 5, 0, 1, 0, 'left'], ['value', 0, 0, 1, 49, 'right'],
];
const S = Object.fromEntries(STYLES.map(([name], i) => [name, i]));
const STYLE_XML = '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;₩&quot;#,##0;[Red]\\-&quot;₩&quot;#,##0"/></numFmts>'
  + `<fonts count="${FONTS.length}">${FONTS.join('')}</fonts><fills count="${FILLS.length}">${FILLS.join('')}</fills>`
  + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border></borders>`
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + `<cellXfs count="${STYLES.length}">${STYLES.map(([, f, bg, border, number, align]) =>
    `<xf numFmtId="${number}" fontId="${f}" fillId="${bg}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment${align ? ` horizontal="${align}"` : ''} vertical="center"${align === 'left' && border + bg ? ' indent="1"' : ''}/></xf>`).join('')}</cellXfs>`
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + '<dxfs count="1"><dxf><font><strike/><color rgb="FF8A8F8B"/></font></dxf></dxfs>';

// ---------- 내보내기 ----------
const row = (...cells) => ({ cells: cells.map(([v, s, f]) => ({ v, s: S[s], f })) });
const blank = { cells: [] };
const LAST = 1000; // 표 아래에 줄을 더해도 계산에 들어가게 넉넉히 잡은 마지막 줄

// 제목, 안내, 이름과 값 줄들, 항목 표로 된 시트
function listSheet({ name, title, note, tab, facts, items, mark }) {
  const width = mark ? 4 : 3;
  const end = 'ABCD'[width - 1];
  const wide = (v, s) => row([v, s], ...Array(width - 1).fill([null, s]));
  const head = facts.length + 5;
  const cells = `C${head + 1}:C${LAST}`;
  const marks = `D${head + 1}:D${LAST}`;
  const rows = [
    { ...wide(title, 'title'), height: 36 }, wide(note, 'note'), blank,
    ...facts.map(({ label, value, formula, style, strong }) => row(
      [label, strong ? 'totalLabel' : 'label'], [null, strong ? 'totalLabel' : 'label'],
      [value, style ?? (strong ? 'total' : formula ? 'sum' : 'money'), formula?.(cells, marks)])),
    blank,
    row(['그룹', 'head'], ['항목', 'head'], ['금액', 'headRight'], ...(mark ? [[mark, 'headCenter']] : [])),
    ...[...groupItems(items).flatMap((g) => g.items), null, null, null].map((i) => row(
      [i?.group || null, 'text'], [i?.name ?? null, 'text'], [i?.amount ?? null, 'money'], ...(mark ? [[i?.paid ? 'O' : (i && spentOf(i)) || null, 'mark']] : []))),
  ];
  return {
    name, tab, rows, widths: [18, 28, 18, 16].slice(0, width),
    merges: [`A1:${end}1`, `A2:${end}2`, ...facts.map((_, i) => `A${i + 4}:B${i + 4}`)],
    extra: mark ? `<conditionalFormatting sqref="A${head + 1}:D${LAST}"><cfRule type="expression" dxfId="0" priority="1"><formula>$D${head + 1}="O"</formula></cfRule></conditionalFormatting>`
      + `<dataValidations count="1"><dataValidation type="list" allowBlank="1" sqref="${marks}"><formula1>"O"</formula1></dataValidation></dataValidations>` : '',
  };
}

// O는 다 지출한 것, 숫자는 일부만 지출한 금액이다
const used = (cells, marks) => `(SUMIF(${marks},"O",${cells})+SUM(${marks}))`;

function monthSheet(month) {
  const { spare, total } = summarize(month);
  return listSheet({
    name: monthName(month.id), title: monthName(month.id), tab: GREEN, mark: '지출함', items: month.items,
    note: '다 지출했으면 ‘지출함’에 O를, 일부만 지출했으면 그 금액을 적어요.',
    facts: [
      { label: '현금', value: month.cash },
      { label: '카드 누적액', value: month.card },
      { label: '남은 고정 지출', value: total - (month.card ?? 0), formula: (cells, marks) => `SUM(${cells})-${used(cells, marks)}` },
      { label: '여분', value: spare, formula: () => 'C4-C5-C6', strong: true },
      { label: PIN, value: month.pin || null, style: 'value' },
    ],
  });
}

function fundSheet(fund, name) {
  const { planned, left, balance } = summarizeFund(fund);
  return listSheet({
    name, title: fund.name, tab: 'FFB7791F', mark: '사용함', items: fund.items,
    note: '별도 자금이에요. 다 썼으면 ‘사용함’에 O를, 일부만 썼으면 그 금액을 적어요.',
    facts: [
      { label: '총액', value: fund.amount },
      { label: '사용 계획', value: planned, formula: (cells) => `SUM(${cells})` },
      { label: '남은 금액', value: left, formula: () => 'C4-C5', strong: true },
      { label: '잔액', value: balance, formula: (cells, marks) => `C4-${used(cells, marks)}` },
      { label: PIN, value: fund.pin || null, style: 'value' },
    ],
  });
}

function summarySheet(state, months, funds, date) {
  const cells = (sheet, style, refs) => refs.map(([value, ref, strong]) => [value, strong ? 'total' : style, `'${sheet.name.replace(/'/g, "''")}'!${ref}`]);
  const rows = [
    { ...row([SUMMARY, 'title'], ...Array(4).fill([null, 'title'])), height: 36 },
    row(['각 시트의 내용을 고쳐서 앱에 다시 불러올 수 있어요. 아래 표는 저절로 계산돼요.', 'note'], ...Array(4).fill([null, 'note'])),
    blank,
    row([EXPORTED, 'label'], [date, 'value']),
    blank,
    row(['달', 'head'], ['현금', 'headRight'], ['카드 누적액', 'headRight'], ['남은 고정 지출', 'headRight'], ['여분', 'headRight']),
  ];
  const links = [];
  const add = (sheet, title, ...values) => {
    rows.push(row([title, 'link'], ...values));
    links.push({ ref: `A${rows.length}`, to: `'${sheet.name.replace(/'/g, "''")}'!A1` });
  };
  for (const { month, sheet } of months) {
    const { spare, total } = summarize(month);
    add(sheet, monthName(month.id), ...cells(sheet, 'sum', [[month.cash ?? 0, 'C4'], [month.card ?? 0, 'C5'], [total - (month.card ?? 0), 'C6'], [spare, 'C7', true]]));
  }
  if (funds.length) {
    rows.push(blank, row(['별도 자금', 'head'], ['총액', 'headRight'], ['사용 계획', 'headRight'], ['남은 금액', 'headRight']));
    for (const { fund, sheet } of funds) {
      const { planned, left } = summarizeFund(fund);
      add(sheet, fund.name, ...cells(sheet, 'sum', [[fund.amount ?? 0, 'C4'], [planned, 'C5'], [left, 'C6', true]]));
    }
  }
  return { name: '요약', tab: 'FF6B6F6C', widths: [20, 18, 18, 18, 18], rows, links, merges: ['A1:E1', 'A2:E2'] };
}

// 엑셀 시트 이름은 31자까지이고, 겹치거나 몇몇 기호를 쓸 수 없다.
function sheetNamer() {
  const taken = new Set(['요약', '템플릿', 'history']);
  return (wanted) => {
    const base = wanted.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 26) || '별도 자금';
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} ${n}`;
    taken.add(name.toLowerCase());
    return name;
  };
}

export function exportXlsx(state, date) {
  const nameSheet = sheetNamer();
  const months = [...state.months].reverse().map((month) => ({ month, sheet: monthSheet(month) }));
  for (const { sheet } of months) nameSheet(sheet.name);
  const funds = state.funds.map((fund) => ({ fund, sheet: fundSheet(fund, nameSheet(fund.name)) }));
  const template = listSheet({
    name: '템플릿', title: TEMPLATE, tab: 'FF2F6FA8', items: state.template.items,
    note: '새 달을 만들 때 가져오는 목록이에요.',
    facts: [{ label: '합계', value: state.template.items.reduce((sum, i) => sum + i.amount, 0), formula: (cells) => `SUM(${cells})`, strong: true }],
  });
  return writeXlsx([summarySheet(state, months, funds, date), ...months.map((m) => m.sheet), template, ...funds.map((f) => f.sheet)], STYLE_XML);
}

// ---------- 불러오기 ----------
export class BackupError extends Error {} // message를 그대로 화면에 보여 준다

// 엑셀이 '2027년 1월'을 날짜로 바꿔 저장했을 수 있다(1899-12-30부터 센 날수).
function readMonthId(value) {
  if (typeof value === 'number') return value > 20000 && value < 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 7) : null;
  const match = value.match(/(\d{4})\s*[년.\-/]\s*(\d{1,2})\s*월?/);
  return match && match[2] >= 1 && match[2] <= 12 ? `${match[1]}-${match[2].padStart(2, '0')}` : null;
}

// 받침에 따라 '을'이나 '를'
function object(word) {
  const code = word.replace(/[‘’']/g, '').at(-1).charCodeAt(0) - 0xAC00;
  return code >= 0 && code < 11172 && code % 28 === 0 ? '를' : '을';
}

function readSheet({ name, rows }) {
  const fail = (y, message) => { throw new BackupError(`‘${name}’ 시트 ${y + 1}번째 줄: ${message}`); };
  const money = (value, y, what) => {
    const number = typeof value === 'number' ? value : /^₩?\s*\d[\d,]*\s*원?$/.test(value) ? Number(value.replace(/\D/g, '')) : NaN;
    if (!Number.isSafeInteger(number) || number < 0) fail(y, `${what}${object(what)} 0 이상의 숫자로 적어 주세요.`);
    return number;
  };
  const marked = (value, y, what, allowed = 'O만') => {
    if (/^(o|ㅇ|○|✓|✔|v|true|1)$/i.test(value)) return true;
    if (value !== '' && !/^(x|-|false|0)$/i.test(value)) fail(y, `‘${what}’에는 ${allowed} 적거나 비워 주세요.`);
    return false;
  };

  const head = rows.findIndex((r) => r.includes('항목') && r.includes('금액'));
  const facts = new Map();
  rows.slice(0, head < 0 ? rows.length : head).forEach((r, y) => {
    const at = r.findIndex((v) => v !== '');
    if (at >= 0 && !facts.has(r[at])) facts.set(r[at], { y, value: r.slice(at + 1).find((v) => v !== '') ?? '' });
  });
  const amount = (label) => {
    const fact = facts.get(label);
    return !fact || fact.value === '' ? null : money(fact.value, fact.y, label);
  };

  const items = [];
  if (head >= 0) {
    const markAt = rows[head].findIndex((v) => v === '지출함' || v === '사용함');
    const [groupAt, nameAt, amountAt] = ['그룹', '항목', '금액'].map((v) => rows[head].indexOf(v));
    rows.slice(head + 1).forEach((r, i) => {
      const y = head + 1 + i;
      const at = (x) => (x < 0 ? '' : r[x] ?? '');
      if ([groupAt, nameAt, amountAt, markAt].every((x) => at(x) === '')) return;
      if (at(nameAt) === '') fail(y, '항목 이름이 비어 있어요.');
      const item = { name: String(at(nameAt)), amount: money(at(amountAt), y, '금액'), group: String(at(groupAt)), paid: false, spent: 0 };
      const mark = at(markAt);
      const label = rows[head][markAt];
      if (/\d/.test(mark) && !/^[01]$/.test(mark)) { // 0과 1은 예전처럼 표시로 읽는다
        const spent = money(mark, y, `‘${label}’`);
        if (spent > item.amount) fail(y, `‘${label}’에 적은 금액이 항목 금액보다 많아요.`);
        setSpent(item, spent);
      } else item.paid = marked(mark, y, label, 'O나 금액만');
      items.push(item);
    });
  }
  return { name, title: rows[0]?.find((v) => v !== '') ?? '', head, facts, items, amount, marked };
}

// 앱의 기록 모양으로 바꾼다. 알아보지 못한 시트의 이름은 skipped에 담는다.
export async function importXlsx(bytes) {
  let sheets;
  try { sheets = await readXlsx(bytes); } catch { throw new BackupError('엑셀(.xlsx) 파일로 읽지 못했어요.'); }
  const state = { version: 1, template: null, months: [], funds: [] };
  const skipped = [];
  for (const sheet of sheets.map(readSheet)) {
    const month = readMonthId(sheet.title) ?? readMonthId(sheet.name);
    if (sheet.title === SUMMARY || sheet.facts.has(EXPORTED)) {
      // 요약은 다른 시트에서 계산한 것이라 읽지 않는다
    } else if (sheet.facts.has('총액') && sheet.head >= 0) {
      // 고정 순서 칸이 없는 예전 백업은 별도 자금을 모두 고정한다(pin이 없으면 validate가 처리)
      const pin = sheet.facts.has(PIN) ? { pin: sheet.amount(PIN) ?? 0 } : {};
      state.funds.push({ name: String(sheet.title), amount: sheet.amount('총액'), ...pin, items: sheet.items });
    } else if (sheet.title === TEMPLATE && sheet.head >= 0) {
      if (state.template) throw new BackupError(`‘${TEMPLATE}’ 시트가 두 개 있어요. 하나만 남겨 주세요.`);
      state.template = { items: sheet.items };
    } else if (month && sheet.facts.has('현금') && sheet.head >= 0) {
      if (state.months.some((m) => m.id === month)) throw new BackupError(`${monthName(month)} 시트가 두 개 있어요. 맨 위 제목을 확인해 주세요.`);
      const old = sheet.facts.get('목록 위에 고정'); // 순서가 생기기 전의 백업
      const pin = sheet.facts.has(PIN) ? { pin: sheet.amount(PIN) ?? 0 } : { pinned: old ? sheet.marked(old.value, old.y, '목록 위에 고정') : false };
      state.months.push({ id: month, cash: sheet.amount('현금'), card: sheet.amount('카드 누적액'), ...pin, items: sheet.items });
    } else skipped.push(sheet.name);
  }
  if (!state.months.length) throw new BackupError('이 앱의 백업 파일이 아니에요. 월별 기록 시트를 찾지 못했어요.');
  state.template ??= { items: [] };
  return { state, skipped };
}
