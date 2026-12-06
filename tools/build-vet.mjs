// Сборка data/vet.json — лечебные сухие корма для страницы vet.html — из выгрузки WB и списка владельца.
// Запуск: node tools/build-vet.mjs <путь к xlsx>   (та же выгрузка, что для build-catalog.mjs)
//
// Какой корм лечебный и к какому направлению относится, решает не сборка, а data/owner/vet-foods.json:
// лечебные корма не взаимозаменяемы, угадывать по названию нельзя. Сборка только сверяет список с выгрузкой:
// корм есть на странице, если есть хотя бы одна его карточка; фасовки — из названий карточек.
// Карточка, похожая на лечебную, но не записанная ни в foods, ни в notVet, — ошибка: владелец решает, куда её.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readSheet } from '../shared/xlsx.mjs';
import { brandKey, cleanName } from './build-catalog.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

// Похоже на лечебный корм — по названию карточки.
export const LOOKS_VET = /при заболеван|печен|почеч|renal|hepatic|gastro|жкт|vet|мочекамен|struvite|oxalate|obesity|диабет|diabet|urinary\s*s\/?o\b|hypoallergenic|гипоаллерген|atopic/iu;

// Фасовка из названия карточки: «7.5кг» → 7500 г, «350 гр.» → 350 г. null — не нашли.
export function packGrams(rawName) {
  const m = /(\d+(?:[.,]\d+)?)\s*(кг|гр|г)\.?\s*$/i.exec(String(rawName).trim());
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return Math.round(/кг/i.test(m[2]) ? n * 1000 : n);
}
export const packText = (g) => (g >= 1000 ? `${String(g / 1000).replace('.', ',')} кг` : `${g} г`);

const CYR = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'ts',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya' };
const slug = (s) => s.toLowerCase().replace(/[а-яё]/g, (c) => CYR[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export function buildVet(rows, owner) {
  const wbOf = new Map();
  for (const f of owner.foods) for (const k of f.wb) {
    if (wbOf.has(k)) throw new Error(`карточка ${k} записана у двух кормов`);
    wbOf.set(k, f);
  }
  for (const k of owner.notVet) if (wbOf.has(k)) throw new Error(`карточка ${k} и в foods, и в notVet`);
  for (const f of owner.foods) {
    if (!owner.areas[f.area]) throw new Error(`${f.brand} ${f.name}: неизвестное направление ${f.area}`);
    if (f.species !== 'cat' && f.species !== 'dog') throw new Error(`${f.brand} ${f.name}: вид ${f.species}`);
  }
  const packs = new Map(owner.foods.map((f) => [f, new Set()]));
  const unknown = new Set();
  for (const r of rows) {
    if (String(r[4] ?? '').trim() !== 'Корм сухой') continue;
    const raw = String(r[3] ?? '');
    const key = `${brandKey(r[5])}|${cleanName(raw)}`;
    const f = wbOf.get(key);
    if (f) { const g = packGrams(raw); if (g) packs.get(f).add(g); continue; }
    if (LOOKS_VET.test(raw) && !owner.notVet.includes(key)) unknown.add(key);
  }
  if (unknown.size) throw new Error('карточки похожи на лечебные, но их нет в data/owner/vet-foods.json (foods или notVet):\n  ' + [...unknown].join('\n  '));
  const seen = new Set(rows.filter((r) => String(r[4] ?? '').trim() === 'Корм сухой').map((r) => `${brandKey(r[5])}|${cleanName(String(r[3] ?? ''))}`));
  const missing = owner.foods.filter((f) => !f.wb.some((k) => seen.has(k)));
  const foods = owner.foods.filter((f) => !missing.includes(f)).map((f) => ({
    id: slug(`${f.brand}-${f.name}-${f.species}`), brand: f.brand, name: f.name, species: f.species, area: f.area,
    packs: [...packs.get(f)].sort((a, b) => a - b).map(packText),
  }));
  return { foods, missing: missing.map((f) => `${f.brand} ${f.name}`) };
}

function main(xlsxPath) {
  const owner = readJson('data/owner/vet-foods.json');
  const { foods, missing } = buildVet(readSheet(xlsxPath, 'Товары'), owner);
  const today = new Date().toISOString().slice(0, 10);
  writeFileSync(join(root, 'data/vet.json'), JSON.stringify({ updated: today, areas: owner.areas, foods }, null, 1) + '\n', 'utf8');
  console.log(`Лечебных кормов: ${foods.length} (кошки ${foods.filter((f) => f.species === 'cat').length}, собаки ${foods.filter((f) => f.species === 'dog').length})`);
  if (missing.length) console.log('Нет в выгрузке, на страницу не попали: ' + missing.join(', '));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) { console.error('Использование: node tools/build-vet.mjs <путь к xlsx>'); process.exit(1); }
  main(process.argv[2]);
}
