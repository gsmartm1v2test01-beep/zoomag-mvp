// Классы кормов из таблицы владельца «Корма WB по брендам и классам.xlsx» (лист «По артикулам»).
// Запуск: node tools/import-classes.mjs <путь к xlsx>   → data/owner/classes.json
//
// Корм норм находит свои карточки WB по тем же ключам, что и build-catalog (марка | название | вид).
// Если название на WB другое, связь задаётся в data/owner/class-aliases.json: id → регулярное выражение
// по наименованию карточки этой марки. Корма, которых нет в таблице, в classes.json не попадают,
// и build-catalog не берёт их в каталог: работаем только с кормами из таблицы.
// Исключения со слов владельца — data/owner/classes-manual.json: класс оттуда важнее таблицы.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readSheet } from '../shared/xlsx.mjs';
import { brandKey, cleanName, speciesOf } from './build-catalog.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

// Подпись класса в таблице → класс подборщика. «Эконом», «Не указан», «Расхождение» → null.
export function classOfLabel(label) {
  const s = String(label ?? '').trim().toLowerCase();
  if (/холистик/.test(s)) return 'holistic';
  if (/супер.?премиум/.test(s)) return 'superpremium';
  if (/^премиум/.test(s)) return 'premium';
  return null;
}

export function importClasses(rows, norms, aliases, manual = {}) {
  const cols = { brand: 1, label: 2, kind: 3, name: 6, basis: 7 };
  const dry = rows.filter((r) => String(r[cols.kind] ?? '').trim() === 'Сухой');
  const foods = {};
  for (const f of norms.foods) {
    const key = `${brandKey(f.brand)}|${f.name}|${f.species}`;
    const re = aliases[f.id] ? new RegExp(aliases[f.id], 'i') : null;
    const hits = dry.filter((r) => {
      if (brandKey(r[cols.brand]) !== brandKey(f.brand)) return false;
      if (re) return re.test(String(r[cols.name]));
      const sp = speciesOf(String(r[cols.name]));
      return sp && `${brandKey(r[cols.brand])}|${cleanName(String(r[cols.name]))}|${sp}` === key;
    });
    if (!hits.length) continue;
    const labels = [...new Set(hits.map((r) => String(r[cols.label]).trim()))];
    const classes = [...new Set(labels.map(classOfLabel))];
    foods[f.id] = {
      class: classes.length === 1 ? classes[0] : null,
      label: labels.join(' / '),
      basis: [...new Set(hits.map((r) => String(r[cols.basis]).trim()))].join(' | '),
      wb: hits.map((r) => String(r[cols.name]).trim()),
    };
  }
  // Слова владельца важнее таблицы: класс и допуск в каталог.
  for (const [id, cls] of Object.entries(manual)) {
    if (!norms.foods.some((f) => f.id === id)) throw new Error(`classes-manual.json: нет корма ${id} в нормах`);
    if (!['premium', 'superpremium', 'holistic'].includes(cls)) throw new Error(`classes-manual.json: класс «${cls}» у ${id}`);
    foods[id] = { class: cls, label: foods[id] ? foods[id].label : '', basis: 'со слов владельца', wb: foods[id] ? foods[id].wb : [] };
  }
  return foods;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const xlsx = process.argv[2];
  if (!xlsx) { console.error('Использование: node tools/import-classes.mjs <путь к xlsx>'); process.exit(1); }
  const norms = readJson('shared/norms.json');
  const aliases = readJson('data/owner/class-aliases.json').aliases;
  const manual = readJson('data/owner/classes-manual.json').foods;
  const foods = importClasses(readSheet(xlsx, 'По артикулам'), norms, aliases, manual);
  const out = {
    note: 'Собирается tools/import-classes.mjs из таблицы владельца, руками не править. Нет корма здесь — нет его в каталоге.',
    source: basename(xlsx),
    foods,
  };
  writeFileSync(join(root, 'data/owner/classes.json'), JSON.stringify(out, null, 1) + '\n');
  const ids = Object.keys(foods);
  console.log(`В таблице: ${ids.length} из ${norms.foods.length} кормов; класс задан у ${ids.filter((id) => foods[id].class).length}`);
  for (const f of norms.foods) if (!foods[f.id]) console.log(`  нет в таблице: ${f.id}`);
  for (const id of ids) if (!foods[id].class) console.log(`  класс не определён: ${id} (${foods[id].label})`);
}
