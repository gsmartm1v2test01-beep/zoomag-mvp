// Чтение листа xlsx без зависимостей: zip (центральный каталог) + sharedStrings + inlineStr.
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('xlsx: не найден конец zip-каталога');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('xlsx: битый центральный каталог');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, { method, compSize, local });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return (name) => {
    const e = entries.get(name);
    if (!e) return null;
    const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
    const data = buf.subarray(start, start + e.compSize);
    if (e.method === 0) return data.toString('utf8');
    if (e.method === 8) return inflateRawSync(data).toString('utf8');
    throw new Error(`xlsx: метод сжатия ${e.method} не поддерживается`);
  };
}

function decode(s) {
  return s.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (m, hex, dec, named) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    if (dec) return String.fromCodePoint(parseInt(dec, 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[named];
  });
}

function textOf(xml) {
  xml = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of xml.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) out += m[1] ?? '';
  return decode(out);
}

function colIndex(ref) {
  let n = 0;
  for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

export function readSheet(xlsxPath, sheetName) {
  const get = readZip(readFileSync(xlsxPath));
  const wb = get('xl/workbook.xml');
  if (!wb) throw new Error('xlsx: нет xl/workbook.xml');
  let rid = null;
  for (const m of wb.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const name = /\bname="([^"]*)"/.exec(m[1]);
    if (name && decode(name[1]) === sheetName) rid = /\br:id="([^"]*)"/.exec(m[1])?.[1];
  }
  if (!rid) throw new Error(`xlsx: нет листа «${sheetName}»`);
  let target = null;
  for (const m of get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    if (/\bId="([^"]*)"/.exec(m[1])?.[1] === rid) target = /\bTarget="([^"]*)"/.exec(m[1])?.[1];
  }
  if (!target) throw new Error('xlsx: нет связи листа');
  const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
  const sheet = get(path);
  if (!sheet) throw new Error(`xlsx: нет файла ${path}`);

  const sstXml = get('xl/sharedStrings.xml');
  const shared = sstXml ? [...sstXml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textOf(m[1] ?? '')) : [];

  const rows = [];
  let seq = 0;
  for (const rm of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = /\br="(\d+)"/.exec(rm[1]);
    const idx = r ? Number(r[1]) - 1 : seq;
    seq = idx + 1;
    const row = [];
    let next = 0;
    for (const cm of (rm[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+\d*)"/i.exec(cm[1]);
      const col = ref ? colIndex(ref[1]) : next;
      next = col + 1;
      const type = /\bt="([^"]*)"/.exec(cm[1])?.[1];
      const body = cm[2] ?? '';
      let val = '';
      if (type === 'inlineStr') val = textOf(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
      else {
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (v !== undefined) val = type === 's' ? shared[Number(v)] ?? '' : decode(v);
      }
      while (row.length < col) row.push('');
      row[col] = val;
    }
    while (rows.length < idx) rows.push([]);
    rows[idx] = row;
  }
  return rows;
}
