// Котята и щенки: список сухих кормов без граммов (норм у этих кормов нет). Чистые функции, классический скрипт.
// Имена верхнего уровня начинаются с young/pickYoung: скрипты на странице делят одну область видимости.
//
// answers: { species, adultSize: 'mini'|'medium'|'large'|'unknown' (только щенок), features, allergies, level }
// data:    { young, rules } — содержимое data/young.json и data/rules.json

const youngShared = typeof module !== 'undefined' && typeof require !== 'undefined'
  ? require('./picker.js')
  : { CLASS_LABEL, ALLERGY_LABEL, LEVEL_LABEL };

// Сколько кормов ещё перечисляем в сообщении продавцу; длиннее — только их число.
const YOUNG_MESSAGE_LIMIT = 10;
const YOUNG_SIZE = { mini: 'вырастет мелким, до 10 кг', medium: 'вырастет средним, 10–25 кг', large: 'вырастет крупным, от 25 кг', unknown: 'каким вырастет, не знаем' };

// Крупному и «не знаю» — только корма с явно подходящим размером.
function youngSizeFits(food, adultSize) {
  if (adultSize === 'large') return !!food.sizes && food.sizes.includes('large');
  if (adultSize === 'mini' || adultSize === 'medium') return !food.sizes || food.sizes.includes(adultSize);
  return !!food.sizes && food.sizes.length === 3;
}

function pickYoung(answers, data) {
  const a = { features: [], allergies: [], level: 'any', ...answers };
  const texts = data.rules.texts || {};
  if (a.features.includes('symptoms')) return { kind: 'stop', reason: 'symptoms', text: texts.symptoms };

  const allergic = a.features.includes('allergy');
  const allergens = allergic ? a.allergies.filter((x) => x !== 'unknown') : [];
  const foods = data.young.foods.filter((f) => f.species === a.species && f.inStock !== false
    && (a.level === 'any' || f.class === a.level)
    && (a.species !== 'dog' || youngSizeFits(f, a.adultSize))
    && (!allergic || f.compositionParsed)
    && !allergens.some((x) => f.allergens[x]));

  const brands = new Map();
  for (const f of [...foods].sort((p, q) => p.brand.localeCompare(q.brand, 'ru') || p.name.localeCompare(q.name, 'ru'))) {
    const key = f.brand.toUpperCase();
    if (!brands.has(key)) brands.set(key, { brand: f.brand, items: [] });
    brands.get(key).items.push({ id: f.id, name: f.name, classLabel: youngShared.CLASS_LABEL[f.class] || null,
      chickenFat: allergens.includes('chicken') && !!f.chickenFat });
  }

  return {
    kind: 'young',
    count: foods.length,
    groups: [...brands.values()],
    fewData: foods.length ? null : texts.fewData,
    notes: [texts.youngNorm].concat(a.species === 'dog' && a.adultSize === 'unknown' ? [texts.youngSizeUnknown] : []),
  };
}

function youngMessage(answers, result) {
  const a = { features: [], allergies: [], level: 'any', ...answers };
  let s = a.species === 'cat' ? 'Котёнок' : `Щенок, ${YOUNG_SIZE[a.adultSize] || YOUNG_SIZE.unknown}`;
  s += '.';
  if (a.features.includes('allergy')) s += ` Аллергия: ${a.allergies.map((x) => youngShared.ALLERGY_LABEL[x]).join(', ') || 'есть'}.`;
  s += ` Сухой, уровень: ${youngShared.LEVEL_LABEL[a.level]}.`;
  const lines = ['Здравствуйте! Подбор на сайте:', s];
  const items = result.groups.flatMap((g) => g.items.map((it) => `${g.brand} ${it.name}`));
  if (items.length > YOUNG_MESSAGE_LIMIT) lines.push(`Подходящих кормов в списке: ${items.length}.`);
  else if (items.length) lines.push('Варианты: ' + items.map((t, i) => `${i + 1}) ${t}`).join('; '));
  lines.push('Подскажите наличие и цену.');
  return lines.join('\n');
}

if (typeof module !== 'undefined') module.exports = { pickYoung, youngMessage };
