// Сборка data/young.json (корма для котят и щенков) и docs/catalog/young-review.csv на сверку.
// Запуск: node tools/build-young.mjs <xlsx выгрузки WB> <xlsx «Корма WB по брендам и классам»>
//
// Норм у этих кормов нет, поэтому они не в shared/norms.json и не в data/catalog.json.
// Правки владельца — data/owner/young-overrides.json, наличие — data/owner/out-of-stock.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readSheet } from '../shared/xlsx.mjs';
import { brandKey, cleanName, compositionOf, ambiguousOf, allergensOf, CHICKEN_FAT, FAT_NOT_ALLERGEN, SIZE, slug } from './build-catalog.mjs';
import { classOfLabel } from './import-classes.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

// «кoтят» в выгрузке бывает с латинской o. «Junior» не берём: так называются и корма для кроликов.
const KITTEN = /к[оo]тят|kitten|babycat/i;
const PUPPY = /(^|[^а-яё])щен|puppy|babydog/i;
const ALL_BREEDS = /all\s*breeds|вс[её]х\s+(щенков\s+)?п[оo]р[оo]д/i;
const SIZES = ['mini', 'medium', 'large'];

function sizesOf(name) {
  if (ALL_BREEDS.test(name)) return [...SIZES];
  const hit = SIZES.filter((k) => SIZE[k].test(name));
  return hit.length === 1 ? hit : null;
}

export function buildYoung(wbRows, classRows, owner) {
  const classByArticle = new Map();
  for (const r of classRows) classByArticle.set(String(r[4] ?? '').trim(), classOfLabel(r[2]));

  // один корм на пару бренд + название без фасовки
  const cards = new Map();
  for (const r of wbRows) {
    const raw = String(r[3] ?? '');
    const species = KITTEN.test(raw) ? 'cat' : PUPPY.test(raw) ? 'dog' : null;
    if (!species) continue;
    const brand = String(r[5] ?? '').trim();
    const name = cleanName(raw);
    const id = 'young-' + slug(`${brandKey(brand)}-${name}`);
    if (!cards.has(id)) cards.set(id, { id, brand, name, species, rows: [] });
    cards.get(id).rows.push({ article: String(r[2] ?? '').trim(), desc: String(r[6] ?? '') });
  }
  for (const id of Object.keys(owner.overrides)) if (!cards.has(id)) throw new Error(`young-overrides.json: нет корма ${id}`);

  const foods = [], review = [];
  for (const { rows, ...card } of cards.values()) {
    const { exclude, note, ...patch } = owner.overrides[card.id] || {};
    const classes = [...new Set(rows.map((r) => classByArticle.get(r.article)).filter(Boolean))];
    const cls = classes.length === 1 ? classes[0] : null;
    const fatOk = FAT_NOT_ALLERGEN.includes('class' in patch ? patch.class : cls);

    const comps = rows.map((r) => compositionOf(r.desc));
    const compositionParsed = comps.every((c) => c && c.complete && !ambiguousOf(c.text));
    const allergens = allergensOf(card.name, fatOk);
    for (const c of comps) if (c) { const a = allergensOf(c.text, fatOk); for (const k in a) allergens[k] ||= a[k]; }
    const chickenFat = fatOk && !allergens.chicken && comps.some((c) => c && new RegExp(CHICKEN_FAT.source, 'i').test(c.text));

    const food = {
      ...card, class: cls, sizes: card.species === 'dog' ? sizesOf(card.name) : null,
      allergens, chickenFat, compositionParsed, inStock: !owner.outOfStock.includes(card.id), ...patch,
    };
    const issues = [];
    if (!food.class) issues.push('нет класса');
    if (food.species === 'dog' && !food.sizes) issues.push('размер неясен');
    if (!food.compositionParsed) issues.push('состав не разобран');
    const comp = comps.find(Boolean)?.text ?? '';
    // Исключённый корм в подбор не идёт, но в таблице сверки остаётся: владелец должен видеть, что убрано.
    if (exclude) { review.push({ food, comp, status: 'исключено', edit: note ?? '' }); continue; }
    foods.push(food);
    const changed = Object.keys(patch);
    review.push({ food, comp, status: issues.length ? 'спорно: ' + issues.join('; ') : 'ok', edit: changed.length ? `${changed.join(', ')}: ${note ?? ''}` : '' });
  }
  return { foods, review };
}

const SPECIES = { cat: 'котёнок', dog: 'щенок' };
const ALLERGEN_RU = { chicken: 'курица', beef: 'говядина', fish: 'рыба', grains: 'злаки' };

function main(wbPath, classPath) {
  const rows = readSheet(wbPath, 'Товары').slice(4).filter((r) => String(r[4] ?? '').trim() === 'Корм сухой');
  const owner = {
    overrides: readJson('data/owner/young-overrides.json').foods,
    outOfStock: readJson('data/owner/out-of-stock.json').ids,
  };
  const { foods, review } = buildYoung(rows, readSheet(classPath, 'По артикулам'), owner);
  writeFileSync(join(root, 'data/young.json'), JSON.stringify({ updated: new Date().toISOString().slice(0, 10), foods }, null, 1) + '\n');

  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['id', 'бренд', 'название', 'вид', 'класс', 'размеры', 'аллергены', 'состав разобран', 'статус', 'правка', 'состав']];
  for (const { food: f, comp, status, edit } of review) {
    lines.push([f.id, f.brand, f.name, SPECIES[f.species], f.class ?? '', f.sizes?.join(', ') ?? '',
      Object.keys(ALLERGEN_RU).filter((k) => f.allergens[k]).map((k) => ALLERGEN_RU[k]).join(', '),
      f.compositionParsed ? 'да' : 'нет', status, edit, comp]);
  }
  writeFileSync(join(root, 'docs/catalog/young-review.csv'), '\ufeff' + lines.map((l) => l.map(cell).join(';')).join('\r\n') + '\r\n');

  const n = (s) => foods.filter((f) => f.species === s).length;
  console.log(`котят: ${n('cat')}, щенков: ${n('dog')}, спорных: ${review.filter((r) => r.status.startsWith('спорно')).length}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [wb, cls] = process.argv.slice(2);
  if (!wb || !cls) { console.error('Использование: node tools/build-young.mjs <xlsx WB> <xlsx классов>'); process.exit(1); }
  main(wb, cls);
}
