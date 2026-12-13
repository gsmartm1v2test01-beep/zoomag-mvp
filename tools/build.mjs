// Встраивает тему, общие стили, данные и скрипты в страницы между маркерами. Идемпотентно.
// Запуск: node tools/build.mjs   (после sync-from-landing, build-catalog или правки src/, data/)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
const require = createRequire(import.meta.url);

// JSON одной строкой; «<» экранируется, чтобы «</script>» в данных не ломал страницу.
const json = (id, p) => `<script type="application/json" id="${id}">${JSON.stringify(JSON.parse(read(p))).replace(/</g, '\\u003c')}</script>`;

// Страницы и что в каждую встраивается. Общее для всех: тема, стили анкеты, кнопки чатов без скриптов, src/wizard.js.
export const PAGES = {
  'index.html': {
    data: { NORMS: ['norms-data', 'shared/norms.json'], CATALOG: ['catalog-data', 'data/catalog.json'], RULES: ['rules-data', 'data/rules.json'], YOUNG: ['young-data', 'data/young.json'] },
    scripts: ['shared/calculator.js', 'src/picker.js', 'src/young-picker.js', 'src/app.js'],
  },
  'litter.html': {
    data: { LITTER: ['litter-data', 'data/litter.json'] },
    scripts: ['src/litter-picker.js', 'src/litter-app.js'],
  },
  'vet.html': {
    data: { VET: ['vet-data', 'data/vet.json'] },
    scripts: ['src/vet-picker.js', 'src/vet-app.js'],
  },
};

// Собранная страница: что должно лежать в файле при текущих исходниках.
export function render(page = 'index.html') {
  const spec = PAGES[page];
  if (!spec) throw new Error(`unknown page ${page}`);
  let html = read(page);
  function inject(start, end, body) {
    const i = html.indexOf(start), j = html.indexOf(end);
    if (i < 0 || j < i) throw new Error(`${page}: markers ${start}/${end} not found`);
    html = html.slice(0, i + start.length) + '\n' + body + '\n' + html.slice(j);
  }
  // Свежая копия модуля: сборка и проверки видят текущие контакты, а не закешированные.
  delete require.cache[require.resolve('../src/wizard.js')];
  const { nojsChat } = require('../src/wizard.js');
  inject('/* THEME:START */', '/* THEME:END */', read('shared/theme.css').trim());
  inject('/* WIZARD-CSS:START */', '/* WIZARD-CSS:END */', read('src/wizard.css').trim());
  inject('<!-- NOJS-CHAT:START -->', '<!-- NOJS-CHAT:END -->', nojsChat());
  for (const [name, [id, p]] of Object.entries(spec.data)) inject(`<!-- ${name}:START -->`, `<!-- ${name}:END -->`, json(id, p));
  inject('<!-- SCRIPTS:START -->', '<!-- SCRIPTS:END -->',
    ['src/wizard.js', ...spec.scripts].map((p) => `<script>\n${read(p).trim()}\n</script>`).join('\n'));
  return html;
}

export const builtNow = (page = 'index.html') => read(page);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const page of Object.keys(PAGES)) writeFileSync(join(root, page), render(page));
}
