// Подбор наполнителя: чистые функции без работы со страницей, как picker.js у корма.
// Единственная точка входа для проверки и повторного использования — pick(answers, data).
//
// answers: { pet: 'kitten'|'adult', current: 'unknown'|'none'|<тип из data.types>,
//            form: 'clumping'|'absorbing'|'any', base: 'natural'|'bentonite'|'any', flush: 'yes'|'no',
//            budget: 'cheap'|'mid'|'any',
//            keep: 'yes'|'change' — при известном нынешнем виде (не задано — как «устраивает»),
//            reasons: [<ключ из data.reasons>] — что не подошло, при «change»,
//            wants: [<ключ из data.reasons с want>] — что важнее, при «unknown» и «none» }  (не заданное — как «не важно»)
// data:    содержимое data/litter.json — { types: { <тип>: { label, natural, flushable, price, diff } }, items: [...],
//            reasons: { <ключ>: { label, want, lift: [{ types, tags, ids }, …], say } },
//            switching: { say } — совет, как перевести на новый наполнитель, при «change»,
//            kitten: { lift, prefer, say, idsSay } — котёнку, который выбирает новый наполнитель (не знает свой,
//              без лотка или меняет): что поднять, что выше среди равных; say — когда показан поднятый натуральный,
//              idsSay — когда показан поднятый по id (Cat Step «для котят») }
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
// Сначала разбираем то, что подняли причины смены, и только потом остальное: иначе «новый вид» без подъёма
// вытеснил бы вторую поднятую марку (растаскивает: Сима и Benek Pinio, а не кукуруза).
// Показываем в порядке списка: первым — самое подходящее.
function diverse(list, lifted) {
  const out = [];
  const take = (part, ok) => { for (const it of part) { if (out.length >= LITTER_MAX) return; if (!out.includes(it) && ok(it)) out.push(it); } };
  for (const part of [list.filter(lifted), list]) {
    take(part, (it) => !out.some((o) => o.type === it.type));
    take(part, (it) => !out.some((o) => o.type === it.type && o.brand === it.brand));
    take(part, () => true);
  }
  return out.sort((x, y) => list.indexOf(x) - list.indexOf(y));
}

const knownType = (a, data) => (data.types[a.current] ? a.current : null);
// «Устраивает» — показываем нынешний вид; «Хочу сменить» — нынешний вид убираем, дальше как без вида.
const keptType = (a, data) => (a.keep !== 'change' ? knownType(a, data) : null);
const changing = (a, data) => !!knownType(a, data) && a.keep === 'change';
const chosenReasons = (a, data) => (changing(a, data) ? (a.reasons || []).filter((r) => data.reasons && data.reasons[r]) : []);
// «Что для вас важнее?» — у кого нынешнего вида нет («не знаю», «ещё нет лотка»): те же причины, если у них есть want.
const chosenWants = (a, data) => (knownType(a, data) ? [] : (a.wants || []).filter((r) => data.reasons && data.reasons[r] && data.reasons[r].want));

// Ступень подъёма: виды (types), конкретные товары (ids) или товары с признаком (tags).
const stepHas = (st, it) => (st.types || []).includes(it.type) || (st.ids || []).includes(it.id)
  || (st.tags || []).some((t) => (it.tags || []).includes(t));

// Подъём товара: у каждого списка ступеней (причина, правило для котёнка) верхняя ступень даёт 1,
// следующие — меньше ((n − i) / n), так что у каждого списка одинаковый вес. Подъёмы складываются.
function liftOf(it, lists) {
  let score = 0;
  for (const steps of lists) {
    const i = steps.findIndex((st) => stepHas(st, it));
    if (i >= 0) score += (steps.length - i) / steps.length;
  }
  return score;
}

function pick(answers, data) {
  const a = answers;
  const known = keptType(a, data);
  const leaving = changing(a, data) ? a.current : null;
  const reasons = chosenReasons(a, data);
  const wants = chosenWants(a, data);
  const typeOrder = Object.keys(data.types);
  let list = data.items.slice();
  // Человек знает свой наполнитель — показываем этот вид у разных производителей (решение владельца 03.12.2026).
  // Вид, основа и смыв тогда не спрашиваются и не учитываются: вид уже известен.
  if (known) list = list.filter((it) => it.type === known);
  else {
    if (leaving) list = list.filter((it) => it.type !== leaving);
    if (a.form === 'clumping') list = list.filter((it) => it.clumping);
    if (a.form === 'absorbing') list = list.filter((it) => !it.clumping);
    if (a.base === 'natural') list = list.filter((it) => data.types[it.type].natural);
    if (a.base === 'bentonite') list = list.filter((it) => it.type === 'bentonite');
    if (a.flush === 'yes') list = list.filter((it) => data.types[it.type].flushable);
  }
  // Котёнку силикагель не предлагаем, кроме разрешённого владельцем. Запоминаем, убрал ли что-то именно котёнок.
  const notForKitten = a.pet === 'kitten' && list.some((it) => !it.kittenOk);
  if (a.pet === 'kitten') list = list.filter((it) => it.kittenOk);
  // Порядок: сначала то, что поднимают причины смены; потом бюджет (не отсекает, только меняет порядок) —
  // виды нужной цены, внутри вида марки нужной цены; потом типы — как в таблице типов владельца, внутри типа — как в каталоге.
  const BUDGET_RANK = { cheap: { 1: 0, 2: 1, 3: 2 }, mid: { 2: 0, 1: 1, 3: 2 } }[a.budget];
  const rank = (p) => (BUDGET_RANK ? BUDGET_RANK[p] : 0);
  const typePrice = (it) => data.types[it.type].price;
  // Котёнку, который выбирает новый наполнитель (не знает свой, без лотка или меняет), — правила владельца:
  // поднять натуральные, среди равных — без запаха. На своём виде, который устраивает, котёнку ничего не меняем.
  const kitten = a.pet === 'kitten' && !known && data.kitten ? data.kitten : null;
  const reasonLift = new Map(list.map((it) => [it.id, liftOf(it, reasons.concat(wants).map((r) => data.reasons[r].lift))]));
  const kittenLift = new Map(list.map((it) => [it.id, kitten ? liftOf(it, [kitten.lift]) : 0]));
  const lift = new Map(list.map((it) => [it.id, reasonLift.get(it.id) + kittenLift.get(it.id)]));
  const prefer = (it) => (kitten && kitten.prefer.some((st) => stepHas(st, it)) ? 1 : 0);
  list.sort((x, y) => lift.get(y.id) - lift.get(x.id) || prefer(y) - prefer(x) || rank(typePrice(x)) - rank(typePrice(y))
    || rank(x.price) - rank(y.price) || typeOrder.indexOf(x.type) - typeOrder.indexOf(y.type));

  const items = diverse(list, (it) => lift.get(it.id) > 0).map((it) => ({
    id: it.id,
    brand: it.brand,
    name: it.name,
    type: it.type,
    typeLabel: data.types[it.type].label,
    clumping: it.clumping,
    sizes: it.sizes,
    tags: it.tags || [],
    price: it.price,
    priceLabel: PRICE_LABEL[it.price],
  }));
  const types = [...new Set(items.map((it) => it.typeLabel))];
  // Причины (или правила для котёнка) кого-то из показанных подняли: про бюджет тогда не говорим —
  // первым стоит не самый дешёвый, а самый подходящий. reasonLifted — подняли именно причины: про них «почему».
  const reasonLifted = items.some((it) => reasonLift.get(it.id) > 0);
  const anyLifted = items.some((it) => lift.get(it.id) > 0);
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
    if (leaving) {
      why.push(`Нынешний наполнитель (${data.types[leaving].label}) не показываем${reasonLifted ? ', сначала то, что помогает с тем, что не подошло' : ''}.`);
    }
    if (wants.length && reasonLifted) why.push(`Сначала то, что для вас важнее: ${wantLabels(wants, data)}.`);
    // Отметил «важное», а под другие ответы поднять нечего (лёгкий при основе «бентонит») — честно скажем.
    else if (wants.length) why.push(`Под «${wantLabels(wants, data)}» среди подходящих по остальным ответам ничего не нашлось — показываем то, что есть.`);
    const wanted = [WHY_FORM[a.form], WHY_BASE[a.base], a.flush === 'yes' ? 'можно смывать в унитаз' : null].filter(Boolean);
    if (wanted.length) why.push(`По вашим ответам: ${wanted.join(', ')}.`);
    else if (!leaving && !wants.length) why.push(a.current === 'none' ? 'Лотка ещё нет — показываем разные виды, чтобы было из чего выбрать.' : 'Нынешний наполнитель неизвестен — показываем разные виды.');
    // Котёнку говорим только про то, что правда показали поднятым: натуральные — say, Cat Step «для котят» — idsSay.
    const kittenShown = items.filter((it) => kittenLift.get(it.id) > 0);
    if (kittenShown.some((it) => !data.types[it.type].natural)) why.push(kitten.idsSay);
    if (kittenShown.some((it) => data.types[it.type].natural)) why.push(kitten.say);
    if (notForKitten && items.some((it) => it.type === 'silica')) why.push('Из силикагеля котёнку подходит только мелкий «Звёздный песок».');
    else if (notForKitten) why.push('Котёнку не предлагаем силикагель, кроме мелкого «Звёздного песка».');
  }
  for (const r of reasons) if (data.reasons[r].say) why.push(data.reasons[r].say);
  // Меняет наполнитель — по любой причине подскажем, как перевести (вопрос из чата, владелец 04.12.2026).
  if (leaving && data.switching) why.push(data.switching.say);
  // Подошёл один товар (впитывающий натуральный — только Сима): выбора нет, так и говорим.
  if (items.length === 1 && !(known === 'silica' && a.pet === 'kitten')) why.push('Под такие ответы у нас один вариант — если нужен выбор, напишите нам.');
  // Про бюджет говорим, только если он и правда поставил первым товар нужной цены, а цены среди подходящих разные.
  // Вид известен — сравниваем марки внутри вида; не известен — виды.
  const PREFERRED = { cheap: 1, mid: 2 }[a.budget];
  const cost = (it) => (known ? it.price : typePrice(it));
  if (items.length && PREFERRED && !anyLifted && cost(items[0]) === PREFERRED && new Set(list.map(cost)).size > 1) why.push(WHY_BUDGET[a.budget]);

  // «Чем отличаются» — по фразе на каждый показанный вид, если их несколько: человеку, который не знает,
  // какой вид взять, иначе выбрать не из чего (вопрос из чата «Какой тип выбрать?», владелец 04.12.2026).
  const shownTypes = [...new Set(items.map((it) => it.type))];
  const explain = shownTypes.length > 1 ? shownTypes.map((t) => `${data.types[t].label} — ${data.types[t].diff}`) : [];

  return {
    items,
    types,
    explain,
    why: why.join(' '),
    summary: summary(a, data),
    empty: items.length ? null : 'По таким ответам готового варианта нет — напишите нам, подберём вручную.',
  };
}

// «чтобы не пахло, лёгкий» — для «почему» и строки для продавца.
const wantLabels = (wants, data) => wants.map((r) => data.reasons[r].want.toLowerCase()).join(', ');

// Ответы одной строкой: для карточки над подборкой и для продавца.
function summary(a, data) {
  const known = keptType(a, data);
  const reasons = chosenReasons(a, data).map((r) => data.reasons[r].label.toLowerCase());
  const now = changing(a, data)
    ? `сейчас ${data.types[a.current].label}, хочу сменить${reasons.length ? ' — ' + reasons.join(', ') : ''}`
    : known ? `сейчас: ${data.types[known].label}${a.keep === 'yes' ? ', устраивает' : ''}` : CURRENT_LABEL[a.current];
  const wants = chosenWants(a, data);
  return [
    PET_LABEL[a.pet],
    now,
    wants.length ? `важно: ${wantLabels(wants, data)}` : null,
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
