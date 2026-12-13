// Сборка data/catalog.json и docs/catalog/catalog-review.csv из выгрузки WB.
// Запуск: node tools/build-catalog.mjs <путь к xlsx>
//
// Каталог расширяет записи shared/norms.json по тому же id. Однозначное заполняется само,
// неоднозначное попадает в CSV сверки, а в каталог идёт безопасное значение:
// класс не задан (корм не проходит фильтр по классу), состав не разобран (корм не видят аллергики).
// Класс и сам допуск в каталог — из data/owner/classes.json (tools/import-classes.mjs из таблицы владельца):
// корма, которого нет в таблице, в каталоге нет. Правки владельца — data/owner/catalog-overrides.json.
// Состав с фото упаковки (data/owner/compositions.json) важнее описания на WB.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readSheet } from '../shared/xlsx.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const ALIASES = readJson('shared/name-aliases.json');

// --- сопоставление строк WB с кормами норм: те же правила, что в zoomag-landing/tools/build-norms.mjs ---
export const brandKey = (b) => String(b ?? '').replace(/[’‘`]/g, "'").trim().replace(/\.+$/, '').trim().replace(/\s+/g, ' ').toUpperCase();
const YOUNG = /котят|kitten|щен|puppy|junior/i;
export function speciesOf(name) {
  if (YOUNG.test(name)) return null;
  if (/кош|кот|cat/i.test(name)) return 'cat';
  if (/соб|dog|пород/i.test(name)) return 'dog';
  return null;
}
// Ключ карточки WB «марка | название | вид» по тем же правилам, что лендинг: псевдонимы из shared/name-aliases.json
// дают новое название, а карточкам без «кошек/собак» в названии — и вид. null — вид не определить.
export function wbKey(brand, rawName) {
  const bk = brandKey(brand), clean = cleanName(rawName);
  const al = ALIASES.find((a) => a.brand === bk && a.from === clean);
  const sp = speciesOf(rawName) ?? (YOUNG.test(rawName) ? null : al?.species ?? null);
  return sp ? `${bk}|${al ? al.to : clean}|${sp}` : null;
}
export function cleanName(raw) {
  let s = String(raw).trim();
  s = s.replace(/^[СсCc]ухой\s+корм\s*/i, '');
  const W = '\\d+(?:[.,]\\d+)?\\s*(?:кг|килограмм\\w*|гр|г|kg|g)\\.?';
  const PACK = `(?:\\d+\\s*[×xхXХ*]\\s*)?${W}(?:\\s*[×xхXХ*]\\s*\\d+\\s*(?:шт\\.?)?)?`;
  s = s.replace(new RegExp(`[\\s,;(–—-]*\\(?${PACK}\\)?[\\s.,;)]*$`, 'i'), '');
  return s.replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/g, '').replace(/\s+/g, ' ');
}

// --- признаки по названию ---
const AGE_SENIOR = /senior|mature|ageing|aging|7\s*\+|пожил|стареющ|старше\s*7|для\s+старых/i;
const PURPOSE = {
  sterilised: /steril|стерил|кастр|neuter/i,
  sensitive: /sensitiv|чувствит|digest|деликатн/i,
  hypoallergenic: /hypoallerg|гипоаллерг/i,
  weight: /\blight\b|weight|контрол[а-яё]*\s+вес|избыточн[а-яё]*\s+вес|лайт/i,
  hairball: /hair\s*ball|вывод[а-яё]*\s+шерст|комк/i,
  'skin-coat': /skin|coat|кож|hair\s*(&|and|и)\s*skin/i,
  urinary: /urinar|уринар|мочев/i,
};
const PROTEIN = {
  chicken: /кур(иц|ин|оч)|цыпл|chicken|птиц|poultry/i,
  turkey: /индейк|indejk|turkey/i,
  duck: /утк|утин|duck/i,
  beef: /говя|beef/i,
  lamb: /ягн[её]н|баран|lamb/i,
  rabbit: /крол|rabbit/i,
  venison: /олен|venison/i,
  pork: /свин|pork/i,
  goose: /гус[ьяеёи]|goose/i,
  quail: /перепе?[её]л|quail/i,
  boar: /кабан|boar/i,
  salmon: /лосос|salmon/i,
  tuna: /тун[ец]|tuna/i,
  fish: /рыб|fish|сельд|форел|треск|сардин/i,
};
export const SIZE = { mini: /mini|small|малых|мелких|миниатюр|\btoy\b/i, medium: /medium|средних/i, large: /large|maxi|giant|крупных|больших/i };

// --- аллергены по составу ---
export const ALLERGEN = {
  chicken: /кур(иц|ин|оч|ы)|цыпл|птиц|chicken|poultry|hen\b/i,
  beef: /говя|бычь|телят|beef/i,
  fish: /рыб|лосос|с[её]мг|тун[ец]|сельд|анчоус|сардин|форел|треск|минта|хек|сайд|путасу|салак|мерлуз|сиг([^а-яё]|$)|скумбр|палтус|пикш|камбал|мойв|кильк|навага|окун|пангасиус|тилапи|криль|морепрод|fish|salmon|tuna|herring|krill|anchov|mackerel|\bcod\b/i,
  // Английские злаки — только с начала слова: иначе «oat» находится в «Coat» (Red Coat, Skin + Coat).
  grains: /пшени|пшен[оа]|кукуруз|маис|(^|[^а-яё])рис|ячмен|(^|[^а-яё])ов[её]с|(^|[^а-яё])овс|ржан|(^|[^а-яё])рож[ья]|(^|[^а-яё])рж[иа]|сорго|(^|[^а-яё])прос[оа]|полб|отруб|злак|зерн|глютен|wheat|(?<![a-z])(corn|maize|rice|barley|oat|rye|sorghum|millet)|\bbran\b/i,
};
// Компоненты, по которым нельзя понять животное («животные белки», «гидролизат», «ароматизатор»),
// печень или альбумин крови без животного, «мясной соус», коллаген, мясо «в том числе …»
// и незаконченный список («… и др.»): такой состав считается неразобранным.
// «Мясо и …» — только отдельное «и»: «мясо индейки» — конкретное мясо.
const AMBIGUOUS = /животн|субпродукт|мясн[а-яё]*\s+мук|мясо\s+и(?![а-яё])|гидролизат(?!\s+(кур|рыб|лосос|говя|утк|индейк|ягн|свин|птиц))|гидролизованн[а-яё]*\s+(бел[ок]|протеин)|ароматиз|вкусов[а-яё]*\s+добавк|дайджест|digest|animal|meat\s+meal|(^|[^а-яё])и\s+(др|т\.?\s*д|прочее)([^а-яё]|$)|(?<![а-яё])(?<!(курин|говяж|индюш|утин|ягнят|ягнёнк|свин|кролич|рыбн|телячь|олен)[а-яё]*\s+)печен[ьи](?!\s+(курин|говяж|индюш|утин|ягнят|ягнёнк|свин|кролич|рыбн|телячь|олен|кур|индейк|утк|говядин))|альбумин|белок\s+крови|мясн[а-яё]*\s+соус|коллаген|\(в\s+том\s+числе/i;
// «Животный жир (очищенный куриный жир 99,5%)»: животное названо в скобках, компонент не неясный.
// Для проверки на неясные компоненты такая запись заменяется содержимым скобок.
const NAMED_ANIMAL = 'курин|кур[аы]|цыпл|птич|птиц|утин|утк|индюш|индейк|говяж|говядин|телячь|свин|баран|ягн|кролич|олен|рыб|лосос';
const ANIMAL_FAT_NAMED = new RegExp(`животн[а-яё]*\\s+жир[а-яё]*\\s*\\(([^()]*(?:${NAMED_ANIMAL})[^()]*)\\)`, 'gi');
export const ambiguousOf = (text) => (text.replace(ANIMAL_FAT_NAMED, '$1').match(AMBIGUOUS) || [null])[0];
const GRAIN_FREE =/без\s*зерн|беззернов|grain[\s-]*free/i;
const COMP_START = /(\S+\s+)?состав\s*[:—–-]\s*/gi;
// Конец состава — только заголовок следующего раздела: «Аналитический …» где угодно, остальные — после точки.
const COMP_END = /аналитическ|[.;]\s*(пищевая ценность|питательн[а-яё]*\s+(ценност|добавк)|гарантированн|энергетическ|пищевые добавки|добавки\s+на\s|витамины\s+на\s|содержание питательных|норм[а-яё]*\s+кормлен|рекомендаци[а-яё]*\s+по\s+кормлен)/i;

// Состав из описания WB: от «Состав:» (не «Аналитический состав:») до следующего раздела.
export function compositionOf(description) {
  const t = String(description ?? '').replace(/&#xA;|&#10;|[\r\n]+/gi, ' ').replace(/\s+/g, ' ');
  for (const m of t.matchAll(COMP_START)) {
    if (m[1] && /аналитическ|химическ|минеральн|витаминн/i.test(m[1])) continue;
    const rest = t.slice(m.index + m[0].length);
    const end = rest.search(COMP_END);
    if (end < 0) return { text: rest.slice(0, 400), complete: false };
    return { text: rest.slice(0, end).trim(), complete: true };
  }
  return null;
}

// Куриный (птичий) жир. Аллергия — реакция на белок, а в очищенном жире белка практически нет,
// поэтому в холистике и суперпремиуме владелец не считает куриный жир аллергеном (решение владельца).
// В премиуме жир по-прежнему считается курицей: качество очистки там не гарантировано.
export const CHICKEN_FAT = /(очищенн[а-яё]*\s+)?(курин[а-яё]*|птич[а-яё]*)\s+жир[а-яё]*|жир[а-яё]*\s+(курин[а-яё]*|кур(иц[а-яё]*)?|цыпл[а-яё]*|птиц[а-яё]*)(?![а-яё])|(chicken|poultry)\s+fat/gi;
export const FAT_NOT_ALLERGEN = ['superpremium', 'holistic'];

// fatOk: класс, где куриный жир не аллерген. Тогда курица ищется в составе без упоминаний жира.
export function allergensOf(text, fatOk = false) {
  const out = {};
  // «Беззерновой», «без зерна», «grain free» — заявление об отсутствии злаков, а не злак.
  const noClaim = text.replace(new RegExp(GRAIN_FREE.source, 'gi'), ' ');
  for (const [k, re] of Object.entries(ALLERGEN)) out[k] = re.test(k === 'chicken' && fatOk ? text.replace(CHICKEN_FAT, ' ') : k === 'grains' ? noClaim : text);
  return out;
}

const CYR = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'ts',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya' };
export const slug = (s) => s.toLowerCase().replace(/[а-яё]/g, (c) => CYR[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
// Линейка: название без белка в конце («… с говядиной», «… из курицы», «… with chicken»).
export function lineOf(f) {
  const base = f.name.replace(/\s+(с|со|из|на|with)\s+.*$/i, '').trim() || f.name;
  return slug(`${f.brand}-${f.species}-${base}`);
}

const CLASSES = ['premium', 'superpremium', 'holistic'];

// Запись после правок владельца: опечатка в правке должна ронять сборку, а не тихо ломать подбор.
function validate(e) {
  const bad = (m) => { throw new Error(`catalog-overrides.json, ${e.id}: ${m}`); };
  if (e.class !== null && !CLASSES.includes(e.class)) bad(`класс «${e.class}», допустимо: ${CLASSES.join(', ')} или null`);
  if (typeof e.compositionParsed !== 'boolean') bad('compositionParsed должен быть true или false');
  if (typeof e.chickenFat !== 'boolean') bad('chickenFat должен быть true или false');
  if (e.chickenFat && (e.allergens.chicken || !FAT_NOT_ALLERGEN.includes(e.class))) bad('chickenFat: только у холистика и суперпремиума без курицы в составе');
  for (const k of Object.keys(ALLERGEN)) if (typeof e.allergens?.[k] !== 'boolean') bad(`allergens.${k} должен быть true или false`);
  for (const k of ['age', 'purpose', 'protein', 'tags']) if (!Array.isArray(e[k])) bad(`${k} должен быть списком`);
  if (!e.age.every((x) => x === 'adult' || x === 'senior')) bad('age: только adult или senior');
  if (e.size !== null && !['mini', 'medium', 'large'].includes(e.size)) bad('size: mini, medium, large или null');
  if (typeof e.inStock !== 'boolean') bad('inStock должен быть true или false');
}

export function buildCatalog(rows, norms, owner) {
  // строки WB → корм норм
  const byKey = new Map(norms.foods.map((f) => [`${brandKey(f.brand)}|${f.name}|${f.species}`, f]));
  const wb = new Map();
  for (const r of rows) {
    const name = String(r[3] ?? '');
    const key = wbKey(r[5], name);
    if (!key) continue;
    const f = byKey.get(key);
    if (!f) continue;
    if (!wb.has(f.id)) wb.set(f.id, []);
    wb.get(f.id).push({ name, desc: String(r[6] ?? '') });
  }

  const foods = [], review = [];
  for (const f of norms.foods) {
    const own = owner.classes[f.id];
    if (!own) { review.push({ f, entry: null, comp: '', status: 'нет в таблице классов владельца: не в каталоге' }); continue; }
    const issues = [];
    const src = {};
    const rowsOf = wb.get(f.id) || [];
    const nameText = f.name;

    const age = AGE_SENIOR.test(nameText) ? ['senior'] : ['adult'];
    src.age = 'название';
    const purpose = Object.keys(PURPOSE).filter((k) => PURPOSE[k].test(nameText));
    src.purpose = 'название';
    const protein = Object.keys(PROTEIN).filter((k) => PROTEIN[k].test(nameText));
    src.protein = 'название';
    if (!protein.length) issues.push('белок не указан в названии');
    const tags = /monoprotein|монопротеин|mono\s*protein/i.test(nameText) ? ['monoprotein'] : [];
    let size = null;
    if (f.species === 'dog') {
      const s = Object.keys(SIZE).filter((k) => SIZE[k].test(nameText));
      if (s.length === 1) size = s[0];
      else if (s.length > 1) issues.push('размер: несколько вариантов в названии, оставлено «для всех»');
      src.size = 'название';
    }

    // состав: из всех строк WB этого корма; разобран, только если найден у всех и без неясных компонентов
    let compositionParsed = false;
    const allergens = { chicken: false, beef: false, fish: false, grains: false };
    const photo = owner.compositions[f.id];
    const comps = photo ? [{ text: photo.text, complete: true }] : rowsOf.map((r) => compositionOf(r.desc));
    const grainFreeClaim = GRAIN_FREE.test(nameText) || rowsOf.some((r) => GRAIN_FREE.test(r.desc));
    // Хондропротекторы в составе собачьего корма — признак joints: подбор поднимает такой корм крупным и пожилым собакам.
    // Правка владельца с полем tags заменяет весь список, joints тогда нужно вписать в неё самому.
    if (f.species === 'dog' && comps.some((c) => c && /глюкозамин|хондроитин/i.test(c.text))) {
      tags.push('joints');
      src.tags = tags.length > 1 ? 'monoprotein — название; joints — состав' : 'joints — состав';
    }
    if (!photo && !rowsOf.length) issues.push('нет строки в выгрузке WB: состав неизвестен');
    else if (comps.some((c) => !c)) issues.push('в описании WB нет состава');
    else if (comps.some((c) => !c.complete)) issues.push('не найден конец состава в описании');
    else if (comps.some((c) => ambiguousOf(c.text))) issues.push('в составе компонент без указания животного: ' + comps.map((c) => ambiguousOf(c.text)).filter(Boolean)[0]);
    else compositionParsed = true;
    const cls = own.class;
    if (cls && !CLASSES.includes(cls)) throw new Error(`classes.json: неизвестный класс «${cls}» для ${f.id}`);
    // Класс с учётом правки владельца: от него зависит, считать ли куриный жир аллергеном.
    const ov = owner.overrides[f.id];
    const fatOk = FAT_NOT_ALLERGEN.includes(ov && 'class' in ov ? ov.class : cls);

    for (const c of comps) if (c) { const a = allergensOf(c.text, fatOk); for (const k in a) allergens[k] ||= a[k]; }
    const fromName = allergensOf(nameText, fatOk);
    for (const k in fromName) allergens[k] ||= fromName[k];
    // Курица только в виде жира: в подборке аллергика на курицу корм остаётся, но с честной пометкой.
    const chickenFat = fatOk && !allergens.chicken && comps.some((c) => c && new RegExp(CHICKEN_FAT.source, 'i').test(c.text));
    if (grainFreeClaim && allergens.grains) issues.push('заявлено «без зерна», но в составе есть злаки: считаем со злаками');
    src.allergens = !compositionParsed ? 'не разобран' : photo ? `состав с фото упаковки (${photo.photo})` : 'состав из описания WB';
    if (chickenFat) src.allergens += '; куриный жир не считаем аллергеном (класс холистик или суперпремиум)';

    if (!cls) issues.push(`класс в таблице владельца: «${own.label}»`);
    src.class = cls ? `таблица владельца: ${own.basis}` : 'не задан';

    const entry = {
      id: f.id, line: lineOf(f), type: 'dry', class: cls, age, purpose, protein,
      allergens, chickenFat, compositionParsed, grainFree: grainFreeClaim && !allergens.grains,
      size, tags, inStock: !owner.outOfStock.includes(f.id), source: src,
    };
    src.line = 'название, автоматически';
    src.inStock = owner.outOfStock.includes(f.id) ? 'владелец: нет в наличии' : 'по умолчанию: есть';

    if (ov) for (const [k, v] of Object.entries(ov)) { if (k === 'note') continue; entry[k] = v; src[k] = 'владелец'; }
    validate(entry);

    foods.push(entry);
    review.push({ f, entry, comp: comps.find(Boolean)?.text ?? '', status: issues.length ? 'спорно: ' + issues.join('; ') : 'ok' });
  }
  return { foods, review };
}

function main(xlsxPath) {
  const norms = readJson('shared/norms.json');
  const owner = {
    classes: readJson('data/owner/classes.json').foods,
    outOfStock: readJson('data/owner/out-of-stock.json').ids,
    overrides: readJson('data/owner/catalog-overrides.json').foods,
    compositions: readJson('data/owner/compositions.json').foods,
  };
  const rows = readSheet(xlsxPath, 'Товары').slice(4).filter((r) => String(r[4] ?? '').trim() === 'Корм сухой');
  const { foods, review } = buildCatalog(rows, norms, owner);

  const today = new Date().toISOString().slice(0, 10);
  writeFileSync(join(root, 'data/catalog.json'), JSON.stringify({ updated: today, foods }, null, 1)
    .replace(/\[\s+("[^"\]]*"(?:,\s+"[^"\]]*")*)\s+\]/g, (m, inner) => '[' + inner.replace(/,\s+/g, ', ') + ']') + '\n');

  const q = (s) => '"' + String(s ?? '').replace(/"/g, '""').replace(/\s+/g, ' ') + '"';
  const sp = { cat: 'кошка', dog: 'собака' };
  const csv = ['id;бренд;название;вид;класс;линейка;назначение;белок;аллергены;состав разобран;статус;состав'].concat(review.map(({ f, entry: e, comp, status }) =>
    !e ? [f.id, f.brand, f.name, sp[f.species], '', '', '', '', '', '', status, ''].map(q).join(';') : [f.id, f.brand, f.name, sp[f.species], e.class ?? '', e.line, e.purpose.join(','), e.protein.join(','),
      Object.keys(e.allergens).filter((k) => e.allergens[k]).join(','), e.compositionParsed ? 'да' : 'нет', status, comp.slice(0, 400)].map(q).join(';')));
  mkdirSync(join(root, 'docs/catalog'), { recursive: true });
  writeFileSync(join(root, 'docs/catalog/catalog-review.csv'), '﻿' + csv.join('\r\n') + '\r\n', 'utf8');

  const n = (p) => foods.filter(p).length;
  console.log(`Каталог: ${foods.length} кормов (кошки ${n((x) => norms.foods.find((f) => f.id === x.id).species === 'cat')}, собаки ${n((x) => norms.foods.find((f) => f.id === x.id).species === 'dog')})`);
  console.log(`Класс задан: ${n((x) => x.class)}; состав разобран: ${n((x) => x.compositionParsed)}; нет в наличии: ${n((x) => !x.inStock)}`);
  console.log(`Нет в таблице классов (не в каталоге): ${review.filter((r) => !r.entry).length}; спорных: ${review.filter((r) => r.entry && r.status !== 'ok').length}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) { console.error('Использование: node tools/build-catalog.mjs <путь к xlsx>'); process.exit(1); }
  main(process.argv[2]);
}
