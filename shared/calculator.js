// Калькулятор нормы корма. Классический скрипт: без export/import, только функции верхнего уровня.

// Вес из поля ввода: «4,5», « 4.5 », «4,5 кг». Возвращает число > 0 или null.
function parseWeight(input) {
  const s = String(input).trim().replace(/\s*кг$/i, '').replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

// Норма для веса kg по таблице points (по возрастанию веса).
// Точка: [kg, g] или диапазон: [kg, gFrom, gTo]. Между точками линейно отдельно для lo и hi.
// Вне таблицы (меньше первой или больше последней точки) возвращает null.
function normFor(points, kg) {
  const first = points[0];
  const last = points[points.length - 1];
  if (kg < first[0] || kg > last[0]) return null;

  const val = p => ({ kg: p[0], lo: p[1], hi: p.length > 2 ? p[2] : p[1] });
  const pts = points.map(val);

  for (const p of pts) {
    if (p.kg === kg) return { lo: p.lo, hi: p.hi };
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (kg > a.kg && kg < b.kg) {
      const t = (kg - a.kg) / (b.kg - a.kg);
      return {
        lo: a.lo + t * (b.lo - a.lo),
        hi: a.hi + t * (b.hi - a.hi),
      };
    }
  }
  return null;
}

// Текст результата: граммы в день и кг в месяц (30 дней), запятая как разделитель.
function formatResult(r) {
  const lo = Math.round(r.lo);
  const hi = Math.round(r.hi);
  const fmtKg = g => (Math.round(g * 3 / 10) / 10).toFixed(1).replace('.', ',');
  if (lo === hi) {
    return `≈ ${lo} г в день · ≈ ${fmtKg(lo)} кг в месяц`;
  }
  return `≈ ${lo}–${hi} г в день · ≈ ${fmtKg(lo)}–${fmtKg(hi)} кг в месяц`;
}

// Слова строки для поиска: строчные, ё как е, апостроф не делит слово (Nature's → natures).
function searchWords(s) {
  return String(s).toLowerCase().replace(/ё/g, 'е').replace(/['’]/g, '')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// Кириллица латиницей по буквам: «стерил» → «steril». Названия кормов почти все латиницей.
const CYR_TO_LATIN = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k',
  л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c',
  ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
const toLatin = w => w.replace(/[а-я]/g, c => CYR_TO_LATIN[c]);

// Подходит ли корм под запрос: с каждого слова запроса (или его латинского написания) начинается
// какое-то слово бренда, названия или русского написания бренда (aliases: { 'Royal Canin': ['Роял Канин'] }).
function foodMatches(food, query, aliases) {
  const ruBrand = (aliases && aliases[food.brand]) || [];
  const words = searchWords([food.brand, food.name, ...ruBrand].join(' '));
  return searchWords(query).every(q => {
    const latin = toLatin(q);
    return words.some(w => w.startsWith(q) || (latin && w.startsWith(latin)));
  });
}

// Интерфейс карточки: список кормов выбранного вида, варианты, пересчёт на лету.
function initCalculator(doc, data) {
  const card = doc.getElementById('calc');
  const foodSel = doc.getElementById('calc-food');
  const weightEl = doc.getElementById('calc-weight');
  const variantWrap = doc.getElementById('calc-variant-wrap');
  const variantLabel = doc.getElementById('calc-variant-label');
  const variantSel = doc.getElementById('calc-variant');
  const resultEl = doc.getElementById('calc-result');
  const sourceEl = doc.getElementById('calc-source');
  const chosenEl = doc.getElementById('calc-chosen');
  const variantChosenEl = doc.getElementById('calc-variant-chosen');
  const searchEl = doc.getElementById('calc-search');
  const searchEmptyEl = doc.getElementById('calc-search-empty');
  const speciesEls = Array.from(doc.querySelectorAll('input[name="species"]'));
  if (!card || !foodSel || !weightEl || !variantSel || !resultEl) return;

  const foods = data.foods;
  const byId = {};
  foods.forEach(f => { byId[f.id] = f; });
  const species = () => (speciesEls.find(r => r.checked) || { value: 'cat' }).value;

  function showHint(text) {
    resultEl.className = 'calc-result calc-hint';
    resultEl.textContent = text;
  }

  function fillFoods() {
    const query = searchEl ? searchEl.value : '';
    const prev = foodSel.value;
    foodSel.textContent = '';
    const list = foods.filter(f => f.species === species() && foodMatches(f, query, data.brandAliases))
      .sort((a, b) => a.brand.localeCompare(b.brand, 'ru') || a.name.localeCompare(b.name, 'ru'));
    let group = null, groupBrand = null;
    list.forEach(f => {
      if (f.brand !== groupBrand) {
        group = doc.createElement('optgroup');
        group.label = f.brand;
        foodSel.appendChild(group);
        groupBrand = f.brand;
      }
      group.appendChild(new Option(f.name, f.id));
    });
    // Пересборка сбрасывает выбор на первый пункт: возвращаем прежний, если он остался в списке.
    if (list.some(f => f.id === prev)) foodSel.value = prev;
    if (searchEmptyEl) searchEmptyEl.hidden = list.length > 0;
    fillVariants();
  }

  function fillVariants() {
    const food = byId[foodSel.value];
    // Закрытое поле на телефоне обрезает название, поэтому полное название под полем.
    if (chosenEl) chosenEl.textContent = food ? food.brand + ' — ' + food.name : '';
    variantSel.textContent = '';
    if (food && food.variants.length > 1) {
      food.variants.forEach((v, i) => variantSel.appendChild(new Option(v.label, String(i))));
      variantLabel.textContent = food.variantLabel || 'Вариант';
      variantWrap.hidden = false;
    } else {
      variantWrap.hidden = true;
    }
    showVariant();
  }

  // Полный текст выбранного варианта под полем: закрытое поле на телефоне его обрезает.
  function showVariant() {
    if (!variantChosenEl) return;
    const food = byId[foodSel.value];
    const v = food && food.variants.length > 1 ? food.variants[Number(variantSel.value) || 0] : null;
    variantChosenEl.textContent = v ? v.label : '';
  }

  // Подсказка вместо результата со ссылкой «уточните у нас в чате».
  function hintWithChat(text) {
    showHint(text);
    const a = doc.createElement('a');
    a.href = '#ask';
    a.textContent = 'уточните у нас в чате';
    resultEl.appendChild(a);
  }

  function update() {
    const food = byId[foodSel.value];
    // Корм не выбран (список пуст, обычно поиск ничего не нашёл): результата нет,
    // под полем поиска в этом случае ссылка «Напишите нам».
    if (!food) { sourceEl.textContent = ''; return showHint(''); }
    // Нормы только сухого корма производитель не даёт: показываем его слова о смешанном кормлении.
    if (food.mixed) {
      sourceEl.textContent = 'Источник: ' + food.sourceNote;
      return hintWithChat(food.mixed + ' Нормы только для сухого корма на упаковке нет — ');
    }
    sourceEl.textContent = 'По таблице производителя: ' + food.sourceNote;
    const raw = weightEl.value;
    if (raw.trim() === '') return showHint('Введите вес питомца');
    const kg = parseWeight(raw);
    if (kg === null) return showHint('Введите вес числом, например 4,5');
    const variant = food.variants[Number(variantSel.value) || 0] || food.variants[0];
    const norm = variant ? normFor(variant.points, kg) : null;
    if (norm === null) return hintWithChat('Для такого веса в таблице производителя нормы нет — ');
    resultEl.className = 'calc-result';
    resultEl.textContent = formatResult(norm);
  }

  speciesEls.forEach(r => r.addEventListener('change', () => { fillFoods(); update(); }));
  foodSel.addEventListener('change', () => { fillVariants(); update(); });
  variantSel.addEventListener('change', () => { showVariant(); update(); });
  weightEl.addEventListener('input', update);
  if (searchEl) searchEl.addEventListener('input', () => { fillFoods(); update(); });

  card.hidden = false;
  fillFoods();
  update();
}

if (typeof document !== 'undefined') {
  initCalculator(document, JSON.parse(document.getElementById('norms-data').textContent));
}

if (typeof module !== 'undefined') module.exports = { parseWeight, normFor, formatResult, foodMatches, initCalculator };
