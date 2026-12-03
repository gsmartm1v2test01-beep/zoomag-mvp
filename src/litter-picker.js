// Подбор наполнителя: чистые функции без работы со страницей, как picker.js у корма.
// Единственная точка входа для проверки и повторного использования — pick(answers, data).
//
// answers: { pet: 'kitten'|'adult', current: 'unknown'|'none'|<тип из data.types>,
//            form: 'clumping'|'absorbing'|'any', base: 'natural'|'bentonite'|'any', flush: 'yes'|'no',
//            budget: 'cheap'|'mid'|'any' }  (не заданное — как «не важно»)
//          «устраивает или сменить» и причины смены добавятся в #19
// data:    содержимое data/litter.json — { types: { <тип>: { label, natural, flushable, price } }, items: [...] }
//          price вида — цена вида среди всех наполнителей; price товара — ₽ его марки внутри вида

const LITTER_MAX = 3;
const PET_LABEL = { kitten: 'котёнок', adult: 'взрослая кошка' };
const CURRENT_LABEL = { unknown: 'сейчас: не знаю', none: 'лотка ещё нет' };
// ₽ товара — цена внутри его вида: «дешевле среди тофу».
const PRICE_LABEL = { 1: 'дешевле', 2: 'средне', 3: 'дороже' };
const FORM_LABEL = { clumping: 'комкующийся', absorbing: 'впитывающий' };
const BASE_LABEL = { natural: 'натуральный', bentonite: 'бентонит' };
const BUDGET_LABEL = { cheap: 'подешевле', mid: 'средний бюджет' };
const WHY_FORM = { clumping: 'комкуется', absorbing: 'впитывает' };
const WHY_BASE = { natural: 'натуральный', bentonite: 'на бентоните' };
const WHY_BUDGET = { cheap: 'Сначала подешевле.', mid: 'Сначала средние по цене.' };

// 2–3 товара так, чтобы выбор был настоящим: сначала по одному каждого типа, потом другие марки того же типа.
// Если марок не хватает (кукуруза у нас только Benek), добираем другими линейками.
function diverse(list) {
  const out = [];
  const take = (ok) => { for (const it of list) { if (out.length >= LITTER_MAX) return; if (!out.includes(it) && ok(it)) out.push(it); } };
  take((it) => !out.some((o) => o.type === it.type));
  take((it) => !out.some((o) => o.type === it.type && o.brand === it.brand));
  take(() => true);
  return out;
}

const knownType = (a, data) => (data.types[a.current] ? a.current : null);

function pick(answers, data) {
  const a = answers;
  const known = knownType(a, data);
  const typeOrder = Object.keys(data.types);
  let list = data.items.slice();
  // Человек знает свой наполнитель — показываем этот вид у разных производителей (решение владельца 03.12.2026).
  // Вид, основа и смыв тогда не спрашиваются и не учитываются: вид уже известен.
  if (known) list = list.filter((it) => it.type === known);
  else {
    if (a.form === 'clumping') list = list.filter((it) => it.clumping);
    if (a.form === 'absorbing') list = list.filter((it) => !it.clumping);
    if (a.base === 'natural') list = list.filter((it) => data.types[it.type].natural);
    if (a.base === 'bentonite') list = list.filter((it) => it.type === 'bentonite');
    if (a.flush === 'yes') list = list.filter((it) => data.types[it.type].flushable);
  }
  // Котёнку силикагель не предлагаем, кроме разрешённого владельцем. Запоминаем, убрал ли что-то именно котёнок.
  const notForKitten = a.pet === 'kitten' && list.some((it) => !it.kittenOk);
  if (a.pet === 'kitten') list = list.filter((it) => it.kittenOk);
  // Порядок: бюджет (не отсекает, только меняет порядок) — сначала виды нужной цены, внутри вида марки нужной цены;
  // потом типы — как в таблице типов владельца, внутри типа — как в каталоге.
  const BUDGET_RANK = { cheap: { 1: 0, 2: 1, 3: 2 }, mid: { 2: 0, 1: 1, 3: 2 } }[a.budget];
  const rank = (p) => (BUDGET_RANK ? BUDGET_RANK[p] : 0);
  const typePrice = (it) => data.types[it.type].price;
  list.sort((x, y) => rank(typePrice(x)) - rank(typePrice(y)) || rank(x.price) - rank(y.price)
    || typeOrder.indexOf(x.type) - typeOrder.indexOf(y.type));

  const items = diverse(list).map((it) => ({
    id: it.id,
    brand: it.brand,
    name: it.name,
    type: it.type,
    typeLabel: data.types[it.type].label,
    clumping: it.clumping,
    sizes: it.sizes,
    price: it.price,
    priceLabel: PRICE_LABEL[it.price],
  }));
  const types = [...new Set(items.map((it) => it.typeLabel))];
  const brands = [...new Set(items.map((it) => it.brand))];

  const why = [];
  if (known && a.pet === 'kitten' && known === 'silica') {
    why.push('Котёнку из силикагеля подходит только мелкий «Звёздный песок».');
  } else if (known) {
    const label = data.types[known].label;
    why.push(brands.length > 1
      ? `Вы берёте ${label} — показываем его у разных производителей.`
      : `${label[0].toUpperCase() + label.slice(1)} у нас только от ${brands[0]} — показываем разные линейки.`);
  } else {
    const wanted = [WHY_FORM[a.form], WHY_BASE[a.base], a.flush === 'yes' ? 'можно смывать в унитаз' : null].filter(Boolean);
    if (wanted.length) why.push(`По вашим ответам: ${wanted.join(', ')}.`);
    else why.push(a.current === 'none' ? 'Лотка ещё нет — показываем разные виды, чтобы было из чего выбрать.' : 'Нынешний наполнитель неизвестен — показываем разные виды.');
    if (notForKitten && items.some((it) => it.type === 'silica')) why.push('Из силикагеля котёнку подходит только мелкий «Звёздный песок».');
    else if (notForKitten) why.push('Котёнку не предлагаем силикагель, кроме мелкого «Звёздного песка».');
  }
  // Подошёл один товар (впитывающий натуральный — только Сима): выбора нет, так и говорим.
  if (items.length === 1 && !(known === 'silica' && a.pet === 'kitten')) why.push('Под такие ответы у нас один вариант — если нужен выбор, напишите нам.');
  // Про бюджет говорим, только если он и правда поставил первым товар нужной цены, а цены среди подходящих разные.
  // Вид известен — сравниваем марки внутри вида; не известен — виды.
  const PREFERRED = { cheap: 1, mid: 2 }[a.budget];
  const cost = (it) => (known ? it.price : typePrice(it));
  if (items.length && PREFERRED && cost(items[0]) === PREFERRED && new Set(list.map(cost)).size > 1) why.push(WHY_BUDGET[a.budget]);

  return {
    items,
    types,
    why: why.join(' '),
    summary: summary(a, data),
    empty: items.length ? null : 'По таким ответам готового варианта нет — напишите нам, подберём вручную.',
  };
}

// Ответы одной строкой: для карточки над подборкой и для продавца.
function summary(a, data) {
  const known = knownType(a, data);
  return [
    PET_LABEL[a.pet],
    known ? `сейчас: ${data.types[known].label}` : CURRENT_LABEL[a.current],
    ...(known ? [] : [FORM_LABEL[a.form], BASE_LABEL[a.base], a.flush === 'yes' ? 'смываю в унитаз' : null]),
    BUDGET_LABEL[a.budget],
  ].filter(Boolean).join('; ');
}

const sizesText = (sizes) => sizes.length ? sizes.join(' / ') : 'фасовку уточнит продавец';

function message(a, result) {
  const lines = ['Здравствуйте! Подбор наполнителя на сайте:', result.summary + '.'];
  if (result.items.length) {
    lines.push('Варианты: ' + result.items.map((it, i) => `${i + 1}) ${it.brand} ${it.name} (${it.typeLabel}, ${sizesText(it.sizes)})`).join('; '));
    lines.push('Подскажите цену.');
  } else {
    lines.push('Готового варианта не нашлось, подберите, пожалуйста.');
  }
  return lines.join('\n');
}

if (typeof module !== 'undefined') module.exports = { pick, summary, message, sizesText };
