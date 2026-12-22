#!/usr/bin/env node
/**
 * Structural publishing check for texts and bundled artwork.
 * This is NOT legal advice and does not prove that a work is non-infringing.
 */
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const problems = [];
const notices = [];
const compendium = path.join(ROOT, 'data', 'compendium');
const categories = ['spells','monsters','items','equipment','feats','backgrounds','species','classes','glossary'];
if (!fs.existsSync(compendium)) problems.push('нет data/compendium');
else {
  let total = 0, original = 0; const missing = [];
  for (const category of categories) {
    const records = readJson(path.join(compendium, `${category}.json`));
    if (!Array.isArray(records)) { problems.push(`не читается ${category}.json`); continue; }
    total += records.length;
    for (const record of records) {
      if (record?.editorial === 'our-table-original-2026-12') original++;
      else if (missing.length < 8) missing.push(`${category}/${record?.title ?? '?'}`);
    }
  }
  if (original !== total) problems.push(`без пометки оригинальной редакции: ${total - original} (${missing.join(', ')})`);
  else notices.push(`✅ ${total} записей помечены как оригинальные редакционные пересказы Our Table.`);
}
if (fs.existsSync(path.join(ROOT, 'data', 'compendium-en'))) problems.push('вернулась папка машинных переводов data/compendium-en');
if (fs.existsSync(path.join(ROOT, 'data', 'raw'))) problems.push('вернулась папка исходного скрапа data/raw');
const offline = path.join(ROOT, 'web', 'public', 'offline', 'compendium');
const meta = readJson(path.join(offline, 'meta.json'));
if (meta) {
  if (meta.editorial !== 'our-table-original-2026-12') problems.push('офлайн-сборка не имеет пометки оригинальной редакции');
  else notices.push('✅ офлайн-сборка помечена оригинальной редакцией.');
  let translated = 0;
  for (const category of categories) {
    for (const record of readJson(path.join(offline, `${category}.json`)) ?? []) {
      if (record.descriptionEn || record.paramsEn || record.monsterEn || record.featuresEn) translated++;
    }
  }
  if (translated) problems.push(`в офлайн-сборке остались машинные переводы: ${translated}`);
  else notices.push('✅ машинных переводов в офлайн-сборке нет.');
}
const images = readJson(path.join(ROOT, 'data', 'bestiary-images.json')) ?? {};
const fromBook = Object.values(images).filter((entry) => entry?.kind === 'mm2014');
if (fromBook.length) problems.push(`иллюстрации из Monster Manual 2014: ${fromBook.length} шт.`);
const generated = Object.values(images).filter((entry) => entry?.kind === 'generated');
if (generated.length) notices.push(`✅ ${generated.length} иллюстраций сгенерированы локально.`);
const music = path.join(ROOT, 'web', 'public', 'music');
if (fs.existsSync(music)) {
  const tracks = fs.readdirSync(music).filter((file) => file.endsWith('.mp3'));
  if (tracks.length) notices.push(`✅ ${tracks.length} музыкальных файлов сгенерированы Stable Audio Open.`);
}
for (const line of notices) console.log(line);
console.log('\nСтруктурные замечания:');
if (!problems.length) console.log('  — не найдено.');
else for (const problem of problems) console.log(`  • ${problem}`);
console.log(problems.length
  ? '\n❌ Есть структурные блокеры. См. NOTICE.md.'
  : '\n✅ Структурных блокеров не найдено. Это не юридическая экспертиза: названия/бренды, не-SRD материал и история Git требуют отдельной проверки. См. NOTICE.md.');
process.exitCode = problems.length ? 1 : 0;
