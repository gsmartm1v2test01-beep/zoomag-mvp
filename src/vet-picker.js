// Лечебные корма по назначению ветеринара: чистые функции без работы со страницей.
// Сайт ничего не советует и не ранжирует: показывает все лечебные корма вида и направления, по марке и названию.
// Какой корм нужен, решает ветеринар — поэтому под списком: «берите тот, что назвал ветеринар».
//
// answers: { species: 'cat'|'dog', area: ключ из data.areas или 'other' — «Другое», кормов нет, только чат }
// data:    содержимое data/vet.json — { areas, foods: [{ id, brand, name, species, area, packs }] }

const VET_TEXTS = {
  choose: 'Берите корм, который назвал ветеринар. Замену — другую марку или другой корм того же направления — согласуйте с ним: лечебные корма не взаимозаменяемы.',
  norm: 'Сколько давать — по назначению ветеринара. Если он не назначил порцию, кормите по таблице на упаковке; продавец подскажет её в чате.',
  notListed: 'Нет нужного корма в списке — напишите нам, продавец проверит, что есть в магазине.',
  empty: 'Таких кормов у нас на сайте нет — напишите нам, продавец проверит, что есть в магазине.',
};
const VET_SPECIES = { cat: 'Кошка', dog: 'Собака' };

// Направления, по которым у вида есть хотя бы один корм, в порядке data.areas.
function vetAreas(species, data) {
  return Object.keys(data.areas).filter((k) => data.foods.some((f) => f.species === species && f.area === k));
}

function vetPick(a, data) {
  const items = data.foods.filter((f) => f.species === a.species && f.area === a.area)
    .slice().sort((p, q) => p.brand.localeCompare(q.brand, 'ru') || p.name.localeCompare(q.name, 'ru'));
  return { items, area: data.areas[a.area] || null, texts: VET_TEXTS };
}

// «Желудок и кишечник (ЖКТ)» → «желудок и кишечник (ЖКТ)»: аббревиатуры не трогаем.
const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);

function vetSummary(a, data) {
  return `${VET_SPECIES[a.species]}. Назначение ветеринара: ${data.areas[a.area] ? lowerFirst(data.areas[a.area]) : 'другое'}.`;
}

function vetMessage(a, res, data) {
  const lines = ['Здравствуйте! Лечебный корм по назначению ветеринара.', vetSummary(a, data)];
  if (res.items.length) lines.push('На сайте: ' + res.items.map((it, i) => `${i + 1}) ${it.brand} ${it.name}`).join('; '));
  lines.push('Ветеринар назначил: (впишите название корма)');
  lines.push('Подскажите наличие и цену.');
  return lines.join('\n');
}

if (typeof module !== 'undefined') module.exports = { vetAreas, vetPick, vetSummary, vetMessage, VET_TEXTS };
