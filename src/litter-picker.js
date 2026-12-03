// Подбор наполнителя: чистые функции без работы со страницей, как picker.js у корма.
// Единственная точка входа для проверки и повторного использования — pick(answers, data).
//
// answers: { pet: 'kitten'|'adult', current: 'unknown'|'none'|<тип из data.types> }
//          (вид, основа, смыв и бюджет добавятся в #18; «устраивает или сменить» и причины — в #19)
// data:    содержимое data/litter.json — { types: { <тип>: { label, natural, flushable } }, items: [...] }

const LITTER_MAX = 3;
const PET_LABEL = { kitten: 'котёнок', adult: 'взрослая кошка' };
const CURRENT_LABEL = { unknown: 'сейчас: не знаю', none: 'лотка ещё нет' };
const PRICE_LABEL = { 1: 'дешевле', 2: 'средне', 3: 'дороже' };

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
  // Котёнку силикагель не предлагаем, кроме разрешённого владельцем.
  if (a.pet === 'kitten') list = list.filter((it) => it.kittenOk);
  // Человек знает свой наполнитель — показываем этот вид у разных производителей (решение владельца 03.12.2026).
  if (known) list = list.filter((it) => it.type === known);
  // Порядок: типы — как в таблице типов владельца, внутри типа — как в каталоге.
  list.sort((x, y) => typeOrder.indexOf(x.type) - typeOrder.indexOf(y.type));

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
    why.push(a.current === 'none' ? 'Лотка ещё нет — показываем разные виды, чтобы было из чего выбрать.' : 'Нынешний наполнитель неизвестен — показываем разные виды.');
    if (a.pet === 'kitten') why.push('Котёнку не предлагаем силикагель, кроме мелкого «Звёздного песка».');
  }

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
  return [PET_LABEL[a.pet], known ? `сейчас: ${data.types[known].label}` : CURRENT_LABEL[a.current]].filter(Boolean).join('; ');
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
