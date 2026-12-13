// Подбор корма: чистые функции без работы со страницей. Классический скрипт, как calculator.js:
// в браузере normFor и formatResult уже глобальные, в Node берутся из shared/calculator.js.
// Единственная точка входа для проверки и для повторного использования вне страницы — pick(answers, data).
//
// answers: { species: 'cat'|'dog', age: 'young'|'adult'|'senior', weight: число кг,
//            sterilised: true|false|null, features: ['allergy','sensitive','weight','hair','symptoms'],
//            allergies: ['chicken','beef','grains','fish','unknown'], level: 'premium'|'superpremium'|'holistic'|'any' }
// data:    { norms, catalog, rules } — содержимое shared/norms.json, data/catalog.json, data/rules.json

const pickerCalc = typeof module !== 'undefined' && typeof require !== 'undefined'
  ? require('../shared/calculator.js')
  : { normFor, formatResult };

const CLASS_LABEL = { premium: 'Премиум', superpremium: 'Суперпремиум', holistic: 'Холистик' };
// Сколько кормов показывать. В карточке #1 было 3, по решению владельца — 5.
const MAX_ITEMS = 5;
const CLASS_ORDER = ['premium', 'superpremium', 'holistic'];
// Соседний класс, если своего меньше двух: к холистику и премиуму — суперпремиум,
// к суперпремиуму — сначала холистик, потом премиум.
const NEAR_CLASS = { holistic: ['superpremium'], premium: ['superpremium'], superpremium: ['holistic', 'premium'] };
const ALLERGEN_LABEL = { chicken: 'курицы', beef: 'говядины', grains: 'злаков', fish: 'рыбы' };
const SIZE_LABEL = { mini: 'для мелких пород', medium: 'для средних пород', large: 'для крупных пород' };

// Хондропротекторы (признак joints) в корме — крупным, от 25 кг, и пожилым собакам (владелец 04.12.2026).
function jointsFor(food, a) {
  return a.species === 'dog' && (a.age === 'senior' || dogSize(a.weight) === 'large') && asList(food.tags).includes('joints');
}

// Размер собаки по весу: до 10 кг — мини, 10–25 кг — средняя, от 25 кг — крупная.
function dogSize(kg) {
  if (kg < 10) return 'mini';
  if (kg < 25) return 'medium';
  return 'large';
}

// Число из строки (FNV-1a): одинаковая строка — одинаковое число, в браузере и в Node.
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const asList = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const overlaps = (a, b) => asList(a).some((x) => asList(b).includes(x));

// Условие правила выполнено, если совпали все его поля. Списки (features, allergies) — хотя бы одно значение.
function ruleApplies(when, a) {
  return Object.entries(when || {}).every(([k, v]) => (Array.isArray(v) ? overlaps(a[k], v) : a[k] === v));
}
// Корм подходит под часть правила (require/exclude/prefer), если по каждому полю есть общее значение.
function ruleMatches(part, food) {
  return Object.entries(part).every(([field, values]) => overlaps(food[field], values));
}

// Строка таблицы нормы: при склонности к полноте — для полных или малоактивных, иначе обычная;
// если таблица по образу жизни — «живёт в доме». Одна строка — она и есть. Выбрать нельзя — null («норму уточним в чате»).
function pickVariant(normFood, features) {
  const vs = normFood.variants;
  if (vs.length === 1) return vs[0];
  const re = features.includes('weight') ? /полнот|избыточ|малоактив|низк/i : /нормальн|обычн/i;
  const hit = vs.filter((v) => re.test(v.label));
  if (hit.length === 1) return hit[0];
  // Таблица по образу жизни (Monge для собак): анкета его не спрашивает — берём «живёт в доме», самую скромную порцию.
  const home = vs.filter((v) => /в доме/i.test(v.label));
  return !hit.length && home.length === 1 ? home[0] : null;
}

// portion — доля нормы производителя (0.8 — обычный корм стерилизованной кошке), 1 — норма как в таблице.
function normOf(normFood, a, portion = 1) {
  if (!normFood) return { text: null, source: null };
  const v = pickVariant(normFood, a.features);
  const t = v ? pickerCalc.normFor(v.points, a.weight) : null;
  const r = t && { lo: t.lo * portion, hi: t.hi * portion };
  return { text: r ? pickerCalc.formatResult(r) : null, grams: r ? (Math.round(r.lo) + Math.round(r.hi)) / 2 : null,
    source: normFood.sourceNote, sourceKind: normFood.source, portion,
    // Производитель норму только для сухого не даёт: вместо граммов — его слова о смешанном кормлении.
    mixed: normFood.mixed || null };
}

// «Для пожилых (с 11 лет)»: возраст — из названия («Ageing 11+»), чтобы хозяин кошки 8 лет видел, что корм не для неё.
function seniorLabel(name) {
  const m = /(\d+)\s*\+/.exec(name || '');
  return m ? `для пожилых (с ${m[1]} лет)` : 'для пожилых';
}

// «Почему подходит»: только признаки каталога, совпавшие с анкетой.
function reasonsFor(food, a, allergens, name) {
  const out = [];
  const p = asList(food.purpose);
  if (a.species === 'cat' && a.sterilised && p.includes('sterilised')) out.push('для стерилизованных');
  // Корм для контроля веса стерилизованной кошке подходит наравне с кормом для стерилизованных (правило sterilised-cat).
  if (a.species === 'cat' && a.sterilised && !p.includes('sterilised') && p.includes('weight') && !a.features.includes('weight'))
    out.push('для контроля веса — подходит стерилизованным');
  if (a.age === 'senior' && asList(food.age).includes('senior')) out.push(seniorLabel(name));
  if (a.species === 'dog' && food.size && food.size === dogSize(a.weight)) out.push(SIZE_LABEL[food.size]);
  if (jointsFor(food, a)) out.push('с глюкозамином и хондроитином для суставов');
  if (a.features.includes('sensitive') && p.includes('sensitive')) out.push('для чувствительного пищеварения');
  if (a.features.includes('weight') && p.includes('weight')) out.push('для контроля веса');
  if (a.features.includes('hair') && p.includes('hairball')) out.push('для вывода шерсти');
  if (a.features.includes('hair') && p.includes('skin-coat')) out.push('для кожи и шерсти');
  if (a.features.includes('allergy') && p.includes('hypoallergenic')) out.push('гипоаллергенный по данным производителя');
  if (a.features.includes('allergy') && asList(food.tags).includes('monoprotein')) out.push('один источник белка');
  if (allergens.length) out.push('в составе нет ' + allergens.map((x) => ALLERGEN_LABEL[x]).join(', '));
  if (allergens.includes('chicken') && food.chickenFat) out.push('есть очищенный куриный жир: белка в нём практически нет, аллергию он обычно не вызывает');
  if (p.includes('urinary')) out.push('для профилактики мочекаменной болезни');
  return out;
}

function pick(answers, data) {
  const a = { features: [], allergies: [], ...answers };
  if (!a.features.includes('allergy')) a.allergies = [];
  const texts = data.rules.texts || {};
  if (a.age === 'young') return { kind: 'stop', reason: 'young', text: texts.young };
  if (a.features.includes('symptoms')) return { kind: 'stop', reason: 'symptoms', text: texts.symptoms };

  const normsById = new Map(data.norms.foods.map((f) => [f.id, f]));
  const active = data.rules.rules.filter((r) => ruleApplies(r.when, a));
  const allergic = a.features.includes('allergy');
  const allergens = allergic ? a.allergies.filter((x) => x !== 'unknown') : [];

  // 1. Отбросить
  const base = data.catalog.foods.filter((food) => {
    const nf = normsById.get(food.id);
    if (!nf || nf.species !== a.species) return false;
    if (food.type !== 'dry' || food.inStock === false) return false;
    if (a.age === 'adult' && !asList(food.age).includes('adult')) return false;
    if (a.species === 'dog' && food.size && food.size !== dogSize(a.weight)) return false;
    for (const r of active) {
      if (r.require && !ruleMatches(r.require, food)) return false;
      if (r.exclude && Object.entries(r.exclude).some(([field, values]) => overlaps(food[field], values))) return false;
    }
    if (allergic && !food.compositionParsed) return false;
    if (allergens.some((x) => food.allergens && food.allergens[x])) return false;
    return true;
  });

  // Правило с «first» (стерилизованная кошка): подходящие корма первыми, остальные ниже с порцией otherPortion.
  const firstRules = active.filter((r) => r.first);
  const isFirst = (food) => firstRules.every((r) => ruleMatches(r.first, food));
  const portionOf = (food) => firstRules.filter((r) => !ruleMatches(r.first, food)).reduce((p, r) => p * (r.otherPortion || 1), 1);

  // 2. Класс и соседний класс. Соседний добавляем, если своего класса меньше двух кормов из «first»:
  // иначе обычные корма своего класса закрыли бы корма для стерилизованных соседнего.
  let pool;
  if (a.level === 'any') pool = base.map((food) => ({ food, nearest: false }));
  else {
    pool = base.filter((f) => f.class === a.level).map((food) => ({ food, nearest: false }));
    for (const near of NEAR_CLASS[a.level] || []) {
      if (pool.filter((x) => isFirst(x.food)).length >= 2) break;
      pool = pool.concat(base.filter((f) => f.class === near).map((food) => ({ food, nearest: true })));
    }
  }

  // 3. Отсортировать. При равенстве — порядок, перемешанный по ответам анкеты, а не по алфавиту каталога:
  // у разных питомцев разные корма, у одного и того же — всегда одна и та же подборка.
  const prefers = active.filter((r) => r.prefer);
  const seed = JSON.stringify([a.species, a.age, a.weight, a.sterilised, a.features, a.allergies, a.level]);
  const scored = pool.map((x) => {
    let score = prefers.filter((r) => Object.entries(r.prefer).some(([field, values]) => overlaps(x.food[field], values))).length;
    if (a.age === 'senior' && asList(x.food.age).includes('senior')) score++;
    const norm = normOf(normsById.get(x.food.id), a, portionOf(x.food));
    // Корм под размер собаки — выше кормов для всех пород; следом — хондропротекторы тем, кому они нужны.
    const sized = a.species === 'dog' && !!x.food.size;
    const joints = jointsFor(x.food, a);
    return { ...x, first: isFirst(x.food), score, sized, joints, norm, brand: normsById.get(x.food.id).brand, tie: hash(seed + x.food.id) };
  });
  scored.sort((p, q) => (q.first - p.first) || (p.nearest - q.nearest) || (q.score - p.score) || (q.sized - p.sized) || (q.joints - p.joints) || (!!q.norm.text - !!p.norm.text)
    || ((q.norm.sourceKind === 'photo') - (p.norm.sourceKind === 'photo')) || (p.tie - q.tie));

  // 4. Первые MAX_ITEMS: не больше одного из линейки; «покажите разные» — не больше одного на класс.
  // Сначала разные марки; вторая линейка той же марки — только если других марок не хватило.
  const chosen = [], lines = new Set(), classes = new Set(), brands = new Set();
  for (const sameBrand of [false, true])
    for (const x of scored) {
      if (chosen.length === MAX_ITEMS) break;
      if (chosen.includes(x) || lines.has(x.food.line)) continue;
      if (!sameBrand && brands.has(x.brand)) continue;
      if (a.level === 'any' && x.food.class && classes.has(x.food.class)) continue;
      lines.add(x.food.line);
      brands.add(x.brand);
      if (x.food.class) classes.add(x.food.class);
      chosen.push(x);
    }
  chosen.sort((p, q) => scored.indexOf(p) - scored.indexOf(q));
  const items = chosen.map((x) => {
    const nf = normsById.get(x.food.id);
    return {
      id: x.food.id, brand: nf.brand, name: nf.name,
      class: x.food.class, classLabel: CLASS_LABEL[x.food.class] || null,
      nearest: x.nearest, reasons: reasonsFor(x.food, a, allergens, nf.name).concat(
        x.first ? [] : firstRules.filter((r) => r.otherReason && !ruleMatches(r.first, x.food)).map((r) => r.otherReason)), norm: x.norm,
    };
  });

  // Пожилому, а корма для пожилых среди показанных нет (у собак в каталоге их нет совсем) — говорим,
  // что показываем корма для взрослых (вопрос из чата «Как подобрать по возрасту?», владелец 04.12.2026).
  const seniorShown = chosen.some((x) => asList(x.food.age).includes('senior'));
  const seniorNone = a.age === 'senior' && items.length && !seniorShown && texts.seniorNone ? [texts.seniorNone[a.species]] : [];

  // Нормы показанных кормов заметно разные (больше чем на 20 %) — объясняем: разная калорийность, кормить по норме
  // своего корма (вопрос из чата «Что значат показатели и калорийность?», владелец 04.12.2026).
  const grams = items.map((it) => it.norm.grams).filter(Boolean);
  const normsDiffer = grams.length > 1 && Math.max(...grams) > Math.min(...grams) * 1.2 && texts.normsDiffer ? [texts.normsDiffer] : [];

  // «Чем отличаются» — только если в подборке разные классы и у владельца есть текст для пары:
  // соседние показанные классы (при трёх — премиум/суперпремиум и суперпремиум/холистик), в конце — texts.priceMyth.
  const shown = CLASS_ORDER.filter((c) => items.some((it) => it.class === c));
  const explain = [];
  for (let i = 1; i < shown.length; i++) {
    const t = (data.rules.explain || {})[`${shown[i]}-vs-${shown[i - 1]}`];
    if (t) explain.push(t);
  }
  if (explain.length && texts.priceMyth) explain.push(texts.priceMyth);

  return {
    kind: 'pick',
    items,
    fewData: items.length < 2 ? texts.fewData : null,
    explain,
    notes: active.filter((r) => r.note).map((r) => r.note).concat(seniorNone, normsDiffer),
  };
}

// --- тексты для страницы и сообщения продавцу ---
const AGE_LABEL = { young: 'до 1 года', adult: '1–7 лет', senior: 'старше 7 лет' };
const FEATURE_LABEL = { allergy: 'аллергия или зуд', sensitive: 'чувствительное пищеварение', weight: 'склонность к полноте', hair: 'шерсть, колтуны' };
const ALLERGY_LABEL = { chicken: 'курица', beef: 'говядина', grains: 'злаки', fish: 'рыба', unknown: 'не знаем на что' };
const LEVEL_LABEL = { premium: 'премиум', superpremium: 'суперпремиум', holistic: 'холистик', any: 'покажите разные' };
const fmtKg = (n) => String(n).replace('.', ',');

// Сводка ответов одной строкой: «Кошка, 4,5 кг, 1–7 лет, стерилизована. Особенности: …»
function summary(a) {
  const parts = [a.species === 'cat' ? 'Кошка' : 'Собака', fmtKg(a.weight) + ' кг', AGE_LABEL[a.age]];
  if (a.species === 'cat' && a.sterilised != null) parts.push(a.sterilised ? 'стерилизована' : 'не стерилизована');
  let s = parts.join(', ') + '.';
  const f = (a.features || []).filter((x) => FEATURE_LABEL[x]);
  s += ' Особенности: ' + (f.length ? f.map((x) => FEATURE_LABEL[x]).join(', ') : 'нет') + '.';
  if (f.includes('allergy') && (a.allergies || []).length) s += ' Аллергия: ' + a.allergies.map((x) => ALLERGY_LABEL[x]).join(', ') + '.';
  s += ' Сухой, уровень: ' + LEVEL_LABEL[a.level] + '.';
  return s;
}

function message(a, result) {
  const lines = ['Здравствуйте! Подбор на сайте:', summary(a)];
  if (result.kind === 'pick' && result.items.length) {
    lines.push('Варианты: ' + result.items.map((it, i) => {
      const g = it.norm.text && it.norm.text.match(/≈ ([\d–]+) г в день/);
      return `${i + 1}) ${it.brand} ${it.name}${g ? ` (~${g[1]} г/день)` : ''}`;
    }).join('; '));
  }
  lines.push('Подскажите наличие и цену.');
  return lines.join('\n');
}

if (typeof module !== 'undefined') module.exports = { pick, summary, message, dogSize, CLASS_LABEL, ALLERGY_LABEL, LEVEL_LABEL };
