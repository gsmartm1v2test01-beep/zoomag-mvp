// Сборка data/litter.json и docs/catalog/litter-review.csv из выгрузки WB.
// Запуск: node tools/build-litter.mjs <путь к xlsx>   (та же выгрузка, что для build-catalog.mjs)
//
// Берутся карточки категории «Наполнители для лотков и клеток» марок из data/owner/litter-overrides.json.
// Тип — по названию, а если в названии его нет — по описанию. Карточка без однозначного типа
// в каталог не попадает и пишется в сверку. Фасовки одной марки, линейки и аромата — один товар.
// Правки владельца (ручные товары, разрешение котятам, переопределения) накладываются поверх выгрузки.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readSheet } from '../shared/xlsx.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const CATEGORY = 'Наполнители для лотков и клеток';
const COL = { name: 3, category: 4, brand: 5, description: 6 };

// Слова типа. «Кукурузный крахмал» (и «крахмал кукурузный») — связующее в тофу (Cat Step Tofu Carbon, Latte),
// а не кукурузный наполнитель.
const TYPE_WORDS = {
  tofu: /тофу|соев|tofu/i,
  bentonite: /бентонит|глин|bentonit/i,
  silica: /силикагел|arctic|silica/i,
  corn: /(?<!крахмал[а-яё]*\s+)кукуруз(?![а-яё]*\s+крахмал)|\bcorn\b/i,
  wood: /древес|pinio/i,
};
// Признак «с углём»: уголь держит запах, его поднимает причина «Пахнет». Кириллица в «Сarbon» — тоже carbon.
// Слово целиком с начала: «треугольный», «прямоугольный» не в счёт.
export const CARBON = /(?<![а-яё])(?:уголь|угол(?![а-яё])|угл[её]м|угл[яю])|[cс]arbon/i;
// «Без запаха» — по названию: прямо «без запаха / без отдушек / нейтральный» или «натуральный / natural / original»,
// если рядом нет «аромат» (Tofu Natural с ароматом лаванды — с запахом). Котёнку такие первыми (владелец 04.12.2026).
export const unscented = (name) => /без запаха|без отдушек|нейтральн/i.test(name) || (/натуральн|natural|original/i.test(name) && !/аромат/i.test(name));
const TAGS = ['carbon', 'unscented'];
const typesIn = (s) => Object.keys(TYPE_WORDS).filter((t) => TYPE_WORDS[t].test(s));
export function typeOf(name, description) {
  const byName = typesIn(name);
  if (byName.length === 1) return { type: byName[0], how: 'название' };
  if (byName.length > 1) return { type: null, how: `в названии несколько типов: ${byName.join(', ')}` };
  const byDesc = typesIn(description);
  if (byDesc.length === 1) return { type: byDesc[0], how: 'описание' };
  return { type: null, how: byDesc.length ? `в описании несколько типов: ${byDesc.join(', ')}` : 'тип не найден' };
}

// Фасовка: «6 л», «15.2 л», «6л.», «12 л / 5,2 кг», «4 кг.». Берём первую величину (литры, если есть).
const SIZE = /(\d+(?:[.,]\d+)?)\s*(л|кг|г)\.?(?:\s*\/\s*\d+(?:[.,]\d+)?\s*(?:л|кг|г)\.?)?(?![а-яё])/i;
const SIZE_ALL = new RegExp(SIZE.source, 'gi');
export function sizeOf(name) {
  const m = SIZE.exec(name);
  return m ? `${m[1].replace('.', ',')} ${m[2].toLowerCase()}` : null;
}
// Название без фасовки и хвостовой пунктуации: так его видит покупатель.
export const cleanName = (name) => String(name).replace(SIZE_ALL, ' ')
  .replace(/\s+([,.;)])/g, '$1').replace(/[\s,.;:–—-]+$/g, '').replace(/^[\s,.;:–—-]+/, '').replace(/\s+/g, ' ');
// Ключ линейки и аромата. Тип уже в ключе товара, поэтому слова о типе и общие слова товары не различают:
// «Минеральный наполнитель Compact White Carbon» и «Наполнитель комкующийся Compact White Carbon» — один товар.
// Кириллица внутри латинского слова («Сarbon») — опечатка в карточке, читаем её латиницей.
const LOOKALIKE = { с: 'c', о: 'o', а: 'a', е: 'e', р: 'p', х: 'x', к: 'k', м: 'm', т: 't', в: 'b', н: 'h' };
const FILLER = /наполнитель|для\s+(?:кошачьего\s+)?туалета(?:\s+кошек)?|для\s+кошек|комкующ[а-я]*|впитывающ[а-я]*|минеральн[а-я]*|растительн[а-я]*|бентонитов[а-я]*|силикагелев[а-я]*|соев[а-я]*|кукурузн[а-я]*|древесн[а-я]*|тофу|с\s+ароматом|аромат/g;
export const lineKey = (name) => cleanName(name).toLowerCase().replace(/ё/g, 'е')
  .replace(/[a-zа-я]+/g, (w) => (/[a-z]/.test(w) ? w.replace(/[соаерхкмтвн]/g, (c) => LOOKALIKE[c]) : w))
  .replace(FILLER, ' ').replace(/[^a-zа-я0-9]+/g, ' ').trim();

const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
export const slug = (s) => s.toLowerCase().replace(/[а-яё]/g, (c) => TR[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Фасовки по порядку: сначала литры, потом килограммы и граммы, внутри единицы — по возрастанию.
const UNIT_RANK = { л: 0, кг: 1, г: 2 };
const bySize = (a, b) => UNIT_RANK[a.split(' ')[1]] - UNIT_RANK[b.split(' ')[1]] || parseFloat(a.replace(',', '.')) - parseFloat(b.replace(',', '.'));

// Марка в начале названия карточки («Borui Наполнитель …») уже стоит перед названием на странице.
function withoutBrand(name, wbBrand, brand) {
  const words = `${wbBrand} ${brand}`.toLowerCase().match(/[a-zа-яё0-9']+/g) || [];
  const first = name.split(/\s+/)[0].toLowerCase();
  return words.includes(first) ? name.slice(first.length).trim() : name;
}

export function buildLitter(rows, owner) {
  const review = [];
  const products = new Map();
  for (const r of rows) {
    const wbBrand = String(r[COL.brand] ?? '').trim();
    const name = String(r[COL.name] ?? '').trim();
    const brand = owner.brands[wbBrand];
    if (!brand) { review.push({ brand: wbBrand, name, status: 'марку не берём' }); continue; }
    if (owner.exclude.name.some((w) => name.toLowerCase().includes(w))) { review.push({ brand: wbBrand, name, status: 'не берём по названию' }); continue; }
    const { type, how } = typeOf(name, String(r[COL.description] ?? ''));
    if (!type) { review.push({ brand: wbBrand, name, status: `нет в каталоге: ${how}` }); continue; }
    // Товар = марка + тип + комкуемость + линейка и аромат. Тип в ключе: у FOR CATS «с лавандой» есть и бентонит,
    // и силикагель. Комкуемость в ключе: впитывающий и комкующийся одной линейки — разные товары.
    const clumping = /впитывающ/i.test(name) ? false : owner.types[type].clumping;
    const shown = withoutBrand(name, wbBrand, brand);
    const base = slug(`${brand.replace(/\s*\(.*\)$/, '')} ${lineKey(shown)}`);
    const key = `${base}|${type}|${clumping}`;
    const size = sizeOf(name);
    let p = products.get(key);
    if (!p) {
      p = { base, brand, name: cleanName(shown), type, clumping, sizes: [], source: 'wb', cards: [] };
      products.set(key, p);
    }
    p.cards.push({ brand: wbBrand, name, how });
    if (CARBON.test(name)) p.carbon = true;
    if (size && !p.sizes.includes(size)) p.sizes.push(size);
  }
  // id — марка и линейка; тип (и «впитывающий») дописываются, только если одно название носят разные товары.
  const all = [...products.values()];
  for (const p of all) {
    const same = all.filter((q) => q.base === p.base);
    p.id = same.length === 1 ? p.base
      : same.filter((q) => q.type === p.type).length === 1 ? `${p.base}-${p.type}`
      : `${p.base}-${p.type}-${p.clumping ? 'komkuyuschiysya' : 'vpityvayuschiy'}`;
    const noSize = p.sizes.length || (owner.products[p.id] || {}).sizes ? '' : '; фасовки нет ни в названии, ни в описании — покажем «уточнит продавец»';
    for (const c of p.cards) review.push({ brand: c.brand, name: c.name, status: `ok: ${p.type} (${c.how}) → ${p.id}${noSize}` });
  }

  const items = [...products.values(), ...owner.manual.items.map((m) => ({ ...m, source: 'manual' }))].map((p) => {
    const t = owner.types[p.type];
    const over = owner.products[p.id] || {};
    // ₽ на карточке — цена марки внутри вида. Новая марка без цены — сборку останавливаем, а не гадаем.
    const price = over.price ?? t.brands[p.brand];
    if (!price) throw new Error(`litter-overrides.json: нет цены марки «${p.brand}» в виде ${p.type} (types.${p.type}.brands)`);
    return {
      id: p.id,
      brand: p.brand,
      name: over.name || p.name,
      type: p.type,
      clumping: over.clumping ?? p.clumping ?? t.clumping,
      price,
      sizes: [...(over.sizes || p.sizes || [])].sort(bySize),
      // Признаки по названию плюс дописанные владельцем (Сима без запаха, хотя в названии этого нет).
      tags: [...new Set([p.carbon || CARBON.test(over.name || p.name) ? 'carbon' : null, unscented(over.name || p.name) ? 'unscented' : null, ...(over.tags || [])].filter(Boolean))],
      kittenOk: p.type !== 'silica' || owner.kittenOk.ids.includes(p.id),
      source: p.source,
    };
  });
  // Два разных товара с одним id: правки владельца легли бы на оба — сборку останавливаем.
  const seen = new Set();
  for (const i of items) {
    if (seen.has(i.id)) throw new Error(`одинаковый id у разных товаров: ${i.id}`);
    seen.add(i.id);
  }
  for (const id of [...owner.kittenOk.ids, ...Object.keys(owner.products).filter((k) => k !== 'note')]) {
    if (!items.some((i) => i.id === id)) throw new Error(`litter-overrides.json: товара ${id} нет в каталоге`);
  }
  for (const it of items) for (const tag of it.tags) if (!TAGS.includes(tag)) throw new Error(`litter-overrides.json: товар ${it.id}: признака ${tag} нет (есть: ${TAGS.join(', ')})`);
  // Причины смены и правила для котёнка ссылаются на виды, признаки и товары каталога: опечатка — сборку останавливаем.
  const checkSteps = (where, steps) => {
    for (const step of steps) {
      for (const tag of step.tags || []) if (!TAGS.includes(tag)) throw new Error(`litter-overrides.json: ${where}: признака ${tag} нет (есть: ${TAGS.join(', ')})`);
      for (const id of step.ids || []) if (!items.some((i) => i.id === id)) throw new Error(`litter-overrides.json: ${where}: товара ${id} нет в каталоге`);
      for (const ty of step.types || []) if (!owner.types[ty]) throw new Error(`litter-overrides.json: ${where}: вида ${ty} нет`);
    }
  };
  const reasons = {};
  for (const [k, v] of Object.entries(owner.reasons)) {
    if (k === 'note') continue;
    if (!v.label) throw new Error(`litter-overrides.json: у причины ${k} нет label`);
    if ('want' in v && !v.want) throw new Error(`litter-overrides.json: у причины ${k} пустой want`);
    checkSteps(`причина ${k}`, v.lift);
    reasons[k] = v;
  }
  if (!owner.switching || !owner.switching.say) throw new Error('litter-overrides.json: нет switching.say — совета, как перевести на новый наполнитель');
  const switching = { say: owner.switching.say };
  const kittenRules = owner.kitten;
  if (!kittenRules || !kittenRules.say || !kittenRules.idsSay) throw new Error('litter-overrides.json: нет kitten.say или kitten.idsSay — строк, почему котёнку это первым');
  checkSteps('kitten.lift', kittenRules.lift || []);
  checkSteps('kitten.prefer', kittenRules.prefer || []);
  const kitten = { lift: kittenRules.lift || [], prefer: kittenRules.prefer || [], say: kittenRules.say, idsSay: kittenRules.idsSay };
  const types = {};
  for (const [k, v] of Object.entries(owner.types)) {
    if (k === 'note') continue;
    if (!v.diff) throw new Error(`litter-overrides.json: у вида ${k} нет diff — строки «Чем отличаются»`);
    types[k] = { label: v.label, natural: v.natural, flushable: v.flushable, price: v.price, diff: v.diff };
  }
  return { types, items, reasons, switching, kitten, review };
}

function main(xlsxPath) {
  const owner = readJson('data/owner/litter-overrides.json');
  const rows = readSheet(xlsxPath, 'Товары').slice(4).filter((r) => String(r[COL.category] ?? '').trim() === CATEGORY);
  const { types, items, reasons, switching, kitten, review } = buildLitter(rows, owner);

  const today = new Date().toISOString().slice(0, 10);
  writeFileSync(join(root, 'data/litter.json'), JSON.stringify({ updated: today, types, items, reasons, switching, kitten }, null, 1)
    .replace(/\[\s+("[^"\]]*"(?:,\s+"[^"\]]*")*)\s+\]/g, (m, inner) => '[' + inner.replace(/,\s+/g, ', ') + ']') + '\n');

  const q = (s) => '"' + String(s ?? '').replace(/"/g, '""').replace(/\s+/g, ' ') + '"';
  const csv = ['бренд;название;статус'].concat(review.map((x) => [x.brand, x.name, x.status].map(q).join(';')));
  mkdirSync(join(root, 'docs/catalog'), { recursive: true });
  writeFileSync(join(root, 'docs/catalog/litter-review.csv'), '﻿' + csv.join('\r\n') + '\r\n', 'utf8');

  const by = (k) => Object.entries(items.reduce((a, i) => ({ ...a, [i[k]]: (a[i[k]] || 0) + 1 }), {})).map(([t, n]) => `${t} ${n}`).join(', ');
  console.log(`Карточек WB: ${rows.length}; товаров в каталоге: ${items.length} (${by('type')})`);
  console.log(`Марки: ${by('brand')}`);
  console.log(`Без фасовки: ${items.filter((i) => !i.sizes.length).map((i) => i.id).join(', ') || 'нет'}`);
  console.log(`Не в каталоге: ${review.filter((x) => !x.status.startsWith('ok')).length} (сверка: docs/catalog/litter-review.csv)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) { console.error('Использование: node tools/build-litter.mjs <путь к xlsx>'); process.exit(1); }
  main(process.argv[2]);
}
