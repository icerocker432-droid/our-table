# Выпуск Our Table

## Что лежит в Git, а что в Releases

В публичном Git — только исходники, оригинальный текстовый компендиум, музыка, иконки,
сборочные скрипты и тесты. **PNG-иллюстраций, node_modules, web/dist, установщиков,
APK, `data/app.db`, keystore и логов в репозитории нет.** Проверить это можно через
`scripts/check-publishable.mjs` и `git status` после сборки.

В Releases лежат готовые бинарные артефакты. Артефакты без PNG легковесные; полные
artwork-издания публикуются отдельно, когда художественный пакет готов и проверен.
Пользовательские данные и приватные ключи в релизы никогда не попадают.

## Источник без PNG: релизная последовательность

Из чистого checkout (нет `web/public/img` и `web/public/bestiary`):

```bash
npm ci
npm --prefix web ci
OURTABLE_INCLUDE_ART=0 npm run build:offline
npm --prefix web run test:unit
npm --prefix web run build
npm run check:licenses
```

Далее на Windows-машине/раннере с .NET Framework и Node.js:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-installer.ps1 -NoArt -SkipWeb
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-linux.ps1 -Arch x64 -NoArt -SkipWeb
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-linux.ps1 -Arch arm64 -NoArt -SkipWeb
# с установленными JDK 17 + Android SDK (platforms;android-34, build-tools;34.0.0):
powershell -NoProfile -ExecutionPolicy Bypass -File android/build.ps1 -NoArt -SkipWeb
```

Скрипты сами проверяют, что в dist не попали каталоги `img`/`bestiary`, и создают
файлы с суффиксом `-noart`: `install/OurTable-Setup-noart.exe`,
`install/OurTable-linux-x64-noart.tar.gz`, `install/OurTable-linux-arm64-noart.tar.gz`,
`install/OurTable-noart.apk`. Для Linux в архив упаковывается официальный Node.js
соответствующей архитектуры. Android-подпись: используйте постоянный keystore в
секретах CI; локальный автогенерированный ключ годится лишь для теста.

Проверить артефакты до загрузки: SHA-256, `tar -tzf`/`unzip -l` — нет `img/`,
`bestiary/`, `.db`, `keystore`, `password`; сервер стартует, `/api/health` ok, в
`/offline/compendium/meta.json` стоит `"art":"not-included"` и `editorial:
our-table-original-2026-12`. Smoke-тест на Linux-архиве: распаковать, `chmod +x node
start.sh`, `PORT=3100 ./node server/index.mjs --no-browser`, `curl` health/meta/sw.

## Полное artwork-издание

Выполняется только в приватном рабочем окружении, где есть PNG-пак. В публичный Git
эти файлы не коммитятся. Подготовка:

1. Распаковать пак в `web/public/img/` и `web/public/bestiary/`; проверить, что для
   всех 2 463 записей есть PNG RGB 800×800, провенанс в манифесте.
2. `OURTABLE_INCLUDE_ART=1 npm run build:offline` (meta получит `art: included`).
3. Собрать клиент и установщики **без** `-NoArt`; имена `OurTable-Setup.exe`,
   `OurTable-linux-<arch>.tar.gz`, `OurTable.apk`.
4. Проверить, что число PNG в архиве 2 463 и SHA совпадают; подписать APK постоянным
   ключом; проверить установку с сохранением `data/app.db`.
5. Приложить артефакты к GitHub Release. **Не добавлять их в Git и не коммитить
   сгенерированные `web/dist`, `install`, манифесты с локальными путями.**

Для больших установщиков Windows/Linux проверьте лимит GitHub на файл релиза
(2 ГиБ); при необходимости используйте внешнее хранилище с контрольными суммами.

## Чистый репозиторий

Публичный репозиторий создаётся заново из очищенного рабочего дерева. Нельзя
переносить старую историю: в прежних локальных коммитах оставались скрапленные
тексты и старые иллюстрации. После создания нового репозитория включите secret
scanning/push protection и добавьте постоянный ключ Android в защищённое хранилище
(не в Git). Не публикуйте локальные бэкапы/карантин.

## Лицензии релиза

- Код — AGPL-3.0-or-later (`LICENSE`).
- Оригинальные тексты — CC BY-SA 4.0 (`LICENSE-CONTENT.md`).
- Сгенерированный арт/музыка — CC BY-SA 4.0 в объёме прав проекта, условия моделей
  отдельно (`LICENSE-ART.md`).
- SRD 5.2.1 — CC BY 4.0, атрибуция в `NOTICE.md` и интерфейсе.
- При каждой сборке приложить LICENSE, LICENSE-CONTENT.md, LICENSE-ART.md, NOTICE.md;
  для AGPL-бинарей также ссылку на соответствующий исходный тег релиза.

Ничего из этого не является юридическим заключением; спорные не-SRD названия и
коммерческое распространение проверяйте отдельно.
