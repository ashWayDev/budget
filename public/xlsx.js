// 작은 엑셀(.xlsx) 쓰기와 읽기. 이 앱의 백업에 필요한 만큼만 다룬다.
// 시트 모양: { name, tab, widths, rows: [{ height, cells: [{ v, f, s }] }], merges, links, extra }
// v는 글자나 숫자(빈 칸은 null), f는 수식, s는 styles에서의 번호다.
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// ---------- zip ----------
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k += 1) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  const record = (size, fields) => {
    const view = new DataView(new ArrayBuffer(size));
    for (const [at, value, bytes] of fields) (bytes === 4 ? view.setUint32(at, value, true) : view.setUint16(at, value, true));
    return new Uint8Array(view.buffer);
  };
  for (const [path, text] of files) {
    const name = encoder.encode(path);
    const data = encoder.encode(text);
    // 압축하지 않고 담는다. 0x0800은 이름이 UTF-8이라는 표시, 33은 1980-01-01이다.
    const common = (at) => [[at, 20], [at + 2, 0x0800], [at + 8, 33], [at + 10, crc32(data), 4], [at + 14, data.length, 4], [at + 18, data.length, 4], [at + 22, name.length]];
    parts.push(record(30, [[0, 0x04034b50, 4], ...common(4)]), name, data);
    directory.push(record(46, [[0, 0x02014b50, 4], [4, 20], ...common(6), [42, offset, 4]]), name);
    offset += 30 + name.length + data.length;
  }
  const size = directory.reduce((sum, d) => sum + d.length, 0);
  const end = record(22, [[0, 0x06054b50, 4], [8, files.length], [10, files.length], [12, size, 4], [16, offset, 4]]);
  const all = [...parts, ...directory, end];
  const out = new Uint8Array(all.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of all) { out.set(part, at); at += part.length; }
  return out;
}

async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('not a zip');
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n -= 1) {
    const [nameLength, extra, comment] = [28, 30, 32].map((i) => view.getUint16(at + i, true));
    const path = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files.set(path, { method: view.getUint16(at + 10, true), data: bytes.subarray(start, start + view.getUint32(at + 20, true)) });
    at += 46 + nameLength + extra + comment;
  }
  return async (path) => {
    const file = files.get(path);
    if (!file) return null;
    if (file.method === 0) return decoder.decode(file.data);
    return new Response(new Blob([file.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}

// ---------- 쓰기 ----------
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const escape = (text) => String(text)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const column = (i) => String.fromCharCode(65 + i);

export function writeXlsx(sheets, styles) {
  const strings = new Map();
  const shared = (text) => {
    if (!strings.has(text)) strings.set(text, strings.size);
    return strings.get(text);
  };
  const cell = ({ v = null, f, s = 0 }, ref) => {
    const formula = f ? `<f>${escape(f)}</f>` : '';
    if (v === null) return `<c r="${ref}" s="${s}"/>`;
    return typeof v === 'number' ? `<c r="${ref}" s="${s}">${formula}<v>${v}</v></c>` : `<c r="${ref}" s="${s}" t="s"><v>${shared(v)}</v></c>`;
  };
  const sheetXml = (sheet, first) => {
    const rows = sheet.rows.map((row, y) => (row.cells.length
      ? `<row r="${y + 1}"${row.height ? ` ht="${row.height}" customHeight="1"` : ''}>${row.cells.map((c, x) => cell(c, `${column(x)}${y + 1}`)).join('')}</row>` : '')).join('');
    const links = sheet.links?.map(({ ref, to }) => `<hyperlink ref="${ref}" location="${escape(to)}"/>`).join('');
    return `${HEAD}<worksheet xmlns="${MAIN}"><sheetPr><tabColor rgb="${sheet.tab}"/><pageSetUpPr fitToPage="1"/></sheetPr>`
      + `<sheetViews><sheetView showGridLines="0"${first ? ' tabSelected="1"' : ''} workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="21" customHeight="1"/>`
      + `<cols>${sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${rows}</sheetData>`
      + `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`
      + `${sheet.extra ?? ''}${links ? `<hyperlinks>${links}</hyperlinks>` : ''}`
      + '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="portrait" fitToHeight="0"/></worksheet>';
  };
  const sheetFiles = sheets.map((sheet, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sheet, i === 0)]);
  const type = (path, name) => `<Override PartName="${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${name}+xml"/>`;
  const relation = (id, name, target) => `<Relationship Id="${id}" Type="${REL}/${name}" Target="${target}"/>`;
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('/xl/workbook.xml', 'sheet.main')}${type('/xl/styles.xml', 'styles')}${type('/xl/sharedStrings.xml', 'sharedStrings')}${sheetFiles.map(([path]) => type(`/${path}`, 'worksheet')).join('')}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${relation('rId1', 'officeDocument', 'xl/workbook.xml')}</Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((sheet, i) => `<sheet name="${escape(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${sheets.map((_, i) => relation(`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`)).join('')}${relation(`rId${sheets.length + 1}`, 'styles', 'styles.xml')}${relation(`rId${sheets.length + 2}`, 'sharedStrings', 'sharedStrings.xml')}</Relationships>`],
    ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${MAIN}">${styles}</styleSheet>`],
    ['xl/sharedStrings.xml', `${HEAD}<sst xmlns="${MAIN}" uniqueCount="${strings.size}">${[...strings.keys()].map((t) => `<si><t xml:space="preserve">${escape(t)}</t></si>`).join('')}</sst>`],
    ...sheetFiles,
  ]);
}

// ---------- 읽기 ----------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (text) => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
  (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[name] ?? all));
// 이 형식의 요소는 같은 이름끼리 겹쳐 있지 않아서 순서대로 찾으면 된다. 이름 앞에 x: 같은 접두어가 붙은 파일도 있다.
const elements = (xml, name) =>
  [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, 'g'))]
    .map(([, attributes, body = '']) => ({ attributes, body }));
const attribute = ({ attributes }, name) => {
  const match = attributes.match(new RegExp(`(?:^|\\s)(?:\\w+:)?${name}=(?:"([^"]*)"|'([^']*)')`));
  return match ? unescape(match[1] ?? match[2]) : null;
};
const textOf = (xml) => elements(xml.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't').map((t) => unescape(t.body)).join('');

// 각 시트를 { name, rows }로 돌려준다. rows[줄][칸]은 글자나 숫자이고, 빈 칸은 ''이다. 줄 번호는 rows의 위치 + 1.
export async function readXlsx(bytes) {
  const read = await unzip(bytes);
  const workbook = await read('xl/workbook.xml');
  if (!workbook) throw new Error('not an xlsx');
  const targets = new Map(elements(await read('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [attribute(r, 'Id'), attribute(r, 'Target')]));
  const strings = elements(await read('xl/sharedStrings.xml') ?? '', 'si').map((si) => textOf(si.body));
  const sheets = [];
  for (const sheet of elements(workbook, 'sheet')) {
    const target = targets.get(sheet.attributes.match(/\w+:id="([^"]*)"/)?.[1]) ?? '';
    const xml = await read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    if (!xml) continue;
    const rows = [];
    let y = -1;
    for (const row of elements(elements(xml, 'sheetData')[0]?.body ?? '', 'row')) {
      y = attribute(row, 'r') ? Number(attribute(row, 'r')) - 1 : y + 1;
      if (y > 20000) break;
      const cells = [];
      let x = -1;
      for (const c of elements(row.body, 'c')) {
        const letters = attribute(c, 'r')?.match(/^[A-Z]+/)?.[0];
        x = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : x + 1;
        const type = attribute(c, 't');
        const value = unescape(elements(c.body, 'v')[0]?.body ?? '');
        cells[x] = type === 's' ? strings[Number(value)] ?? ''
          : type === 'inlineStr' ? textOf(c.body)
          : type === 'b' ? value === '1' ? 'O' : ''
          : type === 'str' || type === 'e' || value === '' ? value : Number(value);
      }
      rows[y] = Array.from(cells, (v) => (typeof v === 'string' ? v.trim() : v ?? ''));
    }
    sheets.push({ name: attribute(sheet, 'name'), rows: Array.from(rows, (r) => r ?? []) });
  }
  return sheets;
}
