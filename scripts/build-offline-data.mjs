// Builds the offline compendium bundle shipped inside the APK.
//
//   data/compendium/<category>.json          (original retellings)
//     -> web/public/offline/compendium/<category>.json        full records
//     -> web/public/offline/compendium/<category>.index.json  list/search summaries
//     -> web/public/offline/compendium/<category>.facets.json filter values
//     -> web/public/offline/compendium/meta.json              counts and version
//
// Vite copies `web/public` into `web/dist`, and the Android build packs that
// folder into the APK, so the same files serve the browser and the app.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarize } from '../server/lib/summary.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SOURCE_DIR = path.join(ROOT, 'data', 'compendium');
const OUT_DIR = path.join(ROOT, 'web', 'public', 'offline', 'compendium');

const CATEGORIES = [
  'spells',
  'monsters',
  'items',
  'equipment',
  'feats',
  'backgrounds',
  'species',
  'classes',
  'glossary',
];

/** Facet keys the UI actually filters on; `sources` is huge and unused. */
const FACET_KEYS = ['level', 'school', 'class', 'tags', 'size', 'type', 'cr', 'rarity'];

/** Local bestiary art index (originals and PNG overrides from Upscayl). */
const BESTIARY_IMAGES = path.join(ROOT, 'data', 'bestiary-images.json');
const PUBLIC_DIR = path.join(ROOT, 'web', 'public');
const ART_FLAG = process.env.OURTABLE_INCLUDE_ART;
const HAS_ART = ['img', 'bestiary'].every((dir) => fs.existsSync(path.join(PUBLIC_DIR, dir)));
if (ART_FLAG === '1' && !HAS_ART) {
  throw new Error('OURTABLE_INCLUDE_ART=1, but web/public/img or web/public/bestiary is missing');
}
// In the public source repository art is an optional release payload. A
// checkout with no PNG folders builds a lightweight no-art bundle by default.
const includeArt = ART_FLAG === '1' || (ART_FLAG !== '0' && HAS_ART);

function readJson(file) {
  const raw = fs.readFileSync(file, 'utf8');
  return JSON.parse(raw);
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value), 'utf8');
}

function normalizeFacets(input) {
  const out = {};
  for (const key of FACET_KEYS) {
    const values = input?.[key];
    if (Array.isArray(values) && values.length) out[key] = values.filter(Boolean);
  }
  return out;
}

function main() {
  if (!fs.existsSync(SOURCE_DIR)) {
    throw new Error(`Нет папки с компендиумом: ${SOURCE_DIR}. Сначала выполните npm run scrape.`);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const counts = [];
  let total = 0;
  const bestiary = includeArt && fs.existsSync(BESTIARY_IMAGES) ? readJson(BESTIARY_IMAGES) : {};

  for (const category of CATEGORIES) {
    const source = path.join(SOURCE_DIR, `${category}.json`);
    if (!fs.existsSync(source)) throw new Error(`Нет файла ${source}`);

    const records = readJson(source);
    if (!Array.isArray(records)) throw new Error(`${source} должен быть массивом`);

    const valid = records.filter((record) => record && record.id && record.title);

    if (!includeArt) {
      for (const record of valid) {
        delete record.image;
        delete record.imageCredit;
      }
    }

    if (category === 'monsters') {
      for (const record of valid) {
        const image = bestiary[record.id];
        if (!image?.img) continue;
        if (!fs.existsSync(path.join(PUBLIC_DIR, String(image.img).replace(/^\/+/, '')))) continue;
        record.image = image.img;
        record.imageCredit = {
          author: image.author || '',
          license: image.license || '',
          source: image.source || '',
        };
      }
    }
    const index = valid.map(summarize).filter(Boolean);

    // The old machine translations were derived from third-party translations
    // and are intentionally not part of the bundle anymore. English mode falls
    // back to the same original Russian editorial text; DM edits work in both.
    for (const key of ['descriptionEn', 'higherLevelsEn', 'paramsEn', 'monsterEn', 'itemEn', 'spellEn', 'featuresEn']) {
      for (const record of valid) delete record[key];
    }
    writeJson(path.join(OUT_DIR, `${category}.json`), valid);
    writeJson(path.join(OUT_DIR, `${category}.index.json`), index);

    const facetsFile = path.join(SOURCE_DIR, `${category}.facets.json`);
    const facets = fs.existsSync(facetsFile) ? normalizeFacets(readJson(facetsFile)) : {};
    writeJson(path.join(OUT_DIR, `${category}.facets.json`), facets);

    counts.push({ category, count: valid.length });
    total += valid.length;
    console.log(
      `${category.padEnd(12)} ${String(valid.length).padStart(5)} записей, ` +
        `индекс ${(JSON.stringify(index).length / 1024).toFixed(0)} КБ, ` +
        `фильтры ${Object.keys(facets).length}`,
    );
  }

  const metaFile = path.join(SOURCE_DIR, 'meta.json');
  const previous = fs.existsSync(metaFile) ? readJson(metaFile) : {};

  writeJson(path.join(OUT_DIR, 'meta.json'), {
    generatedAt: previous.generatedAt ?? new Date().toISOString(),
    builtAt: new Date().toISOString(),
    source: 'Our Table original editorial retellings',
    editorial: previous.editorial ?? 'our-table-original-2026-12',
    art: includeArt ? 'included' : 'not-included',
    total,
    categories: counts,
  });

  // Server-side search in the installed app reads this bundled copy too.
  const searchIndex = path.join(SOURCE_DIR, 'search-index.json');
  if (fs.existsSync(searchIndex)) fs.copyFileSync(searchIndex, path.join(OUT_DIR, 'search-index.json'));

  const size = fs
    .readdirSync(OUT_DIR)
    .reduce((sum, file) => sum + fs.statSync(path.join(OUT_DIR, file)).size, 0);
  console.log(`\nГотово: ${total} записей в ${OUT_DIR}`);
  console.log(`Размер офлайн-компендиума: ${(size / 1024 / 1024).toFixed(1)} МБ`);
  console.log(`Иллюстрации: ${includeArt ? 'включены' : 'не включены (no-art)'}`);
}

main();
