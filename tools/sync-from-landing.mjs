// Копирует общие файлы из лендинга в shared/ и пишет shared/SOURCE.md.
// Запуск: node tools/sync-from-landing.mjs [путь к лендингу]   (по умолчанию ../zoomag-landing)
// Порядок: правка в лендинге → push лендинга → этот скрипт → node tools/build.mjs → push MVP.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const defaultLanding = resolve(root, '..', 'zoomag-landing');
const lf = (s) => s.replace(/\r\n/g, '\n');

// CSS-переменные тем и кнопка темы из <style> лендинга: от «:root {» до общих стилей
// и от «.theme-toggle {» до «#hero». Если маркеры пропали, сборка падает, а не копирует мусор.
export function extractTheme(html) {
  html = lf(html);
  const cut = (from, to) => {
    const i = html.indexOf(from), j = html.indexOf(to, i);
    if (i < 0 || j < 0) throw new Error(`theme: не найден фрагмент ${from} … ${to}`);
    return html.slice(i, j).trimEnd();
  };
  return '/* Копия из zoomag-landing/index.html. Руками не править: node tools/sync-from-landing.mjs */\n'
    + cut(':root {', '*, *::before') + '\n' + cut('.theme-toggle {', '#hero') + '\n';
}

// Что и откуда копируется: путь в shared/ → функция, читающая лендинг.
export const FILES = {
  'norms.json': (l) => lf(readFileSync(join(l, 'data/norms.json'), 'utf8')),
  'name-aliases.json': (l) => lf(readFileSync(join(l, 'data/name-aliases.json'), 'utf8')),
  'calculator.js': (l) => lf(readFileSync(join(l, 'src/calculator.js'), 'utf8')),
  'xlsx.mjs': (l) => lf(readFileSync(join(l, 'tools/xlsx.mjs'), 'utf8')),
  'theme.css': (l) => extractTheme(readFileSync(join(l, 'index.html'), 'utf8')),
};

function sync(landing) {
  if (!existsSync(join(landing, 'data/norms.json'))) {
    console.error(`Лендинг не найден: ${landing}`);
    process.exit(1);
  }
  const git = (...a) => execFileSync('git', ['-C', landing, ...a], { encoding: 'utf8' }).trim();
  const commit = git('rev-parse', '--short', 'HEAD');
  const dirty = git('status', '--porcelain', '--', 'data/norms.json', 'data/name-aliases.json', 'src/calculator.js', 'tools/xlsx.mjs', 'index.html');
  for (const [name, read] of Object.entries(FILES)) writeFileSync(join(root, 'shared', name), read(landing));
  writeFileSync(join(root, 'shared/SOURCE.md'), [
    '# Откуда файлы в shared/',
    '',
    'Копии из репозитория `zoomag-landing`. Руками не править: правка идёт в лендинге,',
    'потом `node tools/sync-from-landing.mjs` и `node tools/build.mjs`.',
    '',
    `Коммит лендинга: \`${commit}\`${dirty ? ' (с незакоммиченными правками: перед push MVP закоммитьте лендинг и повторите синхронизацию)' : ''}`,
    '',
    '| Файл | Откуда |',
    '|---|---|',
    '| `norms.json` | `data/norms.json` |',
    '| `calculator.js` | `src/calculator.js` |',
    '| `xlsx.mjs` | `tools/xlsx.mjs` |',
    '| `theme.css` | переменные тем и кнопка темы из `<style>` в `index.html` |',
    '',
  ].join('\n'));
  console.log(`shared/ обновлён из ${landing} @ ${commit}${dirty ? ' (лендинг с незакоммиченными правками!)' : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  sync(process.argv[2] ? resolve(process.argv[2]) : defaultLanding);
}
