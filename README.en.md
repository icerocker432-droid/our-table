# Our Table

**Our Table** is a self-hosted server and web client for tabletop adventures: a shared
table, live chat and dice rolls, initiative, music, GM notes, shops, adventures,
character sheets and an editable compendium. It runs on your local network without
cloud accounts or subscriptions.

> Unofficial project. Not affiliated with or endorsed by Wizards of the Coast.
> “Dungeons & Dragons” and related names are trademarks of Wizards of the Coast.

[Русский](README.md) | English

## A note from the author

I'm not a programmer. I made Our Table for myself and my friends so we could have a
better table to play at. The code, writing, illustrations and builds were made with
the help of neural networks: I came up with what the table should be like, tested it
and kept working at it until it felt right.

That's why the project is open, too: if Our Table is useful to you as well, I'd be
glad of feedback, bug reports and help.

## Versions and artwork

- **Public source code** — this repository. It does not contain the compendium's PNG
  illustrations: source, text, music, build scripts and tests take tens of megabytes
  rather than gigabytes.
- **No-art builds v1.10.0** — Windows, Linux x86_64/ARM64 and Android. This is the
  regular top Latest release: [Our Table v1.10.0](https://github.com/icerocker432-droid/our-table/releases/tag/v1.10.0).
  The builds include the full functionality without compendium illustrations; the GM
  can upload their own via the article editor.
- **Artwork edition v1.10.0** is published as a separate large release:
  [Artwork Edition — Our Table v1.10.0](https://github.com/icerocker432-droid/our-table/releases/tag/artwork-v1.10.0).
  It includes Windows x64, Linux x64/ARM64 and Android with 2,463 illustrations, the same
  v1.10.0 code and updates through Releases. The artwork pack is licensed separately
  (see `LICENSE-ART.md`); use the no-art builds above for a smaller download.
- **iOS** is not supported or built. The web version works in a browser on an iPad or
  iPhone as an ordinary client of the server.

## Features

- Self-hosted Node.js + Express + Socket.IO server with built-in SQLite (`node:sqlite`).
- Chat, participant presence, dice, private GM rolls and a shared real-time table.
- **3D dice in chat:** animated d4/d6/d8/d10/d12/d20/d100 (d100 is a pair of
  ten-sided dice), with real faces carrying the rolled values and advantage/disadvantage
  support. Three.js is loaded as a separate chunk only when rendering is enabled and
  only after a new roll.
- **Local “3D dice in chat” slider.** When off, there is no canvas and no Three.js
  import; rolls remain ordinary numeric messages. The setting stays on the device.
- **PNG dice textures.** Seven default PNGs live in `web/public/dice-textures/`; the
  “Textures” dialog lets you upload your own PNG up to 4 MB for each die type. It is
  stored in IndexedDB on that device only and is not sent to the server; the face
  numbers stay intact.
- **GM slider “DM rolls are visible to players”.** In the hidden position the server
  marks the roll `dmOnly`, sends it only to DM sockets and removes it from players'
  history/API. A player cannot forge a hidden roll. The setting applies to the GM's
  rolls in chat, the dice pad, combat and character-sheet rolls on that device until
  toggled.
- Combat: initiative, rounds, HP, conditions and hiding opponents from players.
- GM adventures: scenes, descriptions, checks, encounters and rewards; publishing to
  the table.
- Character sheets, inventory, spells, level-ups, local drafts and sending to the party.
- Shops, music and scene ambience, private GM notes and NPCs.
- A compendium of 2,463 original editorial articles: spells, bestiary, items, equipment,
  feats, backgrounds, species, classes and glossary.
- GM compendium editor: image, text, separate “Damage” and “Which dice to roll” fields;
  edits are stored in SQLite and can be reset.
- **Personal player compendium with DM-approved merge.** Players create private articles
  and propose edits to text, damage and dice formulas without changing the shared
  compendium. On joining a table they are offered to send the differences to the DM. The
  DM sees a live “Before / After” comparison **without images** and approves or rejects
  each new entry and edit separately. Approved changes become shared on the server
  immediately; rejected changes are not offered again until the player edits them. If
  the DM already changed the same article, the conflict never overwrites the DM version.
- **Generators after sign-in and private files.** The Generators tab is available only to
  signed-in users: a tavern generator with individually locked fields, character
  backstories built from a choice of 70 compendium background chips with their skills and feat, names for 50 peoples built from Tolmatch language syllables with male/female endings and sonorous Russian/English meanings or custom samples, a random people’s name with meaning in the randomizer, an editable newspaper for
  printing to PDF, and a randomizer with a custom table. Results can be downloaded or
  saved. In “My files”, both players and the DM can keep their own PDFs and UTF‑8 text
  files (up to 25 MB, 60 files): listing, downloads and deletion are owner-only.
- **Tolmatch — D&D translator after sign-in.** Fifteen original fictional vernaculars,
  including Deep Speech and Druidic: each language builds new words from its own
  syllables rather than romanising Russian. Five original scripts, English input and
  a tabletop English dictionary, thieves’ cant. A separate **English transcription**
  underneath the signs shows how to read them; copy text/PNG and save to private files.
- Russian and English interface; Android offline mode for characters and adventures.

## Support the project

Our Table stays free and open. If you would like to help it grow, you can make a
voluntary contribution via [Lava.top](https://app.lava.top/4212315326?donate=open).
Support is not a subscription, unlocks no paid features and does not affect access
to releases. Payment is handled by Lava.top under the platform's terms; the app
never receives or stores payment details.

The interface includes a “Support” link; on narrow screens it is available in the
page footer. Forks can configure the address in `web/src/support.ts` or with
`VITE_SUPPORT_URL` at client build time. The Lava.top API key is not part of the
app or Git repository.

## Quick start from source

You need Node.js **22.5+** (a current LTS release is recommended) and npm. Windows
build scripts require Windows PowerShell/.NET Framework; Android builds require JDK 17
and the Android SDK.

```bash
npm install
npm --prefix web install
npm run build:offline      # with no PNG directories, builds a no-art bundle automatically
npm --prefix web run build
npm start                  # http://localhost:3000
```

`data/compendium` is the only required dataset for building. If `web/public/img` and
`web/public/bestiary` contain the artwork pack, `build:offline` includes it; choose
explicitly with `OURTABLE_INCLUDE_ART=1` or `0`. Full artwork builds are made only in
the private working environment containing the PNG pack.

### Checks

```bash
npm --prefix web run test:unit
npm run check:licenses      # structural check, not a legal opinion
```

## Ready-made builds

Artifacts are published in GitHub Releases. No-art file names:

| Platform | File | Requirements |
|---|---|---|
| Windows 10/11 x64 | `OurTable-Setup-noart.exe` | Nothing else to install: Node.js is bundled |
| Linux x86_64 | `OurTable-linux-x64-noart.tar.gz` | glibc x86_64 distribution; Node.js is bundled |
| Linux ARM64 | `OurTable-linux-arm64-noart.tar.gz` | ARM64 Linux (Raspberry Pi and similar); Node.js is bundled |
| Android 7+ | `OurTable-noart.apk` | Regular client with local mode; signed by the project side |
| macOS | no native build published | Run the server from source with Node.js and open the web client in a browser |

Windows: run the installer; a shortcut appears in the Start menu and on the desktop.

Linux:

```bash
tar -xzf OurTable-linux-x64-noart.tar.gz
cd OurTable-linux-x64-noart
chmod +x install.sh start.sh node
./install.sh                 # ~/.local/share/OurTable + a shortcut
our-table                    # or ~/.local/bin/our-table
```

Android: copy the APK to the device and allow installation from an unknown source.
Play Protect may warn about a self-signed APK. The app works locally or connects to a
running Our Table server over Wi-Fi.

## Building releases without PNG

All commands are run from a clean source tree **without** `web/public/img` and
`web/public/bestiary`. Scripts with `-NoArt` additionally verify that PNG files did
not sneak into the output and write `*-noart` files into `install/`.

```powershell
# Windows x64 (.NET Framework csc.exe and npm dependencies; node.exe is taken from PATH)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-installer.ps1 -NoArt

# Linux x64 / ARM64: Node.js for the target platform is downloaded from nodejs.org and bundled
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-linux.ps1 -Arch x64 -NoArt
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-linux.ps1 -Arch arm64 -NoArt

# Android (JDK 17, Android SDK: platforms;android-34 and build-tools;34.0.0)
powershell -NoProfile -ExecutionPolicy Bypass -File android/build.ps1 -NoArt -Sdk C:\Android\Sdk
```

`install/` and `web/dist/` are generated directories excluded from Git. The Android
signing key (`android/keystore/`) is never committed: use a persistent release key from
CI secrets or a vault. Without one, the script creates a local key automatically.

## Artwork editions

An artwork release needs the unpacked art pack:

- `web/public/img/<category>/…png` — 1,728 compendium illustrations;
- `web/public/bestiary/…png` — 735 bestiary illustrations;
- optionally `data/bestiary-images.json` with attribution/seed;
- `OURTABLE_INCLUDE_ART=1 npm run build:offline` before building the client.

These PNG files, generation manifests and full installers do not enter the source
repository. They are attached to Releases as separate files; licensing and attribution
are in `LICENSE-ART.md`. In a no-art build, records get an empty `image` field, so the
client neither requests missing files nor displays broken images.

## Data and updates

- Windows: `%LOCALAPPDATA%\OurTable\data\app.db` (WAL files sit alongside it).
- Linux: `~/.local/share/OurTable/data/app.db`.
- Android local mode: browser/WebView storage on the device.
- `data/app.db`, `-wal`, `-shm`, backups and logs are not tracked by Git.
- Back up the whole `data` directory before reinstalling. Uninstalling should not delete
  your database; never overwrite it with an empty one.

## Layout

```text
server/       Express API, Socket.IO, SQLite, compendium and static files
web/          React + TypeScript + Vite; web/src — source, web/public — music/icons
data/         original compendium and metadata; no PNGs or personal database
android/      native WebView shell and APK build without Gradle
installer/    Windows launcher source and Linux templates
launcher/     source for the standalone Windows server launcher
scripts/      client/offline data/installer builds and checks
assets/       project icons
```

## Licences and contributing

| What | Licence | Text/terms |
|---|---|---|
| Server, client, scripts and Android shell code | AGPL-3.0-or-later | [`LICENSE`](LICENSE) |
| Original editorial text | CC BY-SA 4.0 | [`LICENSE-CONTENT.md`](LICENSE-CONTENT.md) |
| Generated illustrations, music and PNG dice textures | CC BY-SA 4.0 (to the extent the project can license them) | [`LICENSE-ART.md`](LICENSE-ART.md) |
| SRD 5.2.1 material | CC BY 4.0, © Wizards of the Coast LLC | [`NOTICE.md`](NOTICE.md) |
| Third-party npm dependencies | package licences | `node_modules/<package>/LICENSE*` |

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a PR. Please do not submit
third-party translations, scans from books, real passwords, tokens, databases or key
files. Report vulnerabilities privately as described in [`SECURITY.md`](SECURITY.md).

**Text provenance.** These are original Our Table retellings, not official rules and
not an old scrape. Names and mechanics partly rely on SRD 5.2.1 under CC BY 4.0; some
names belong to material outside the SRD. No guarantee of legal cleanliness for
commercial use is given; details and limitations are in [`NOTICE.md`](NOTICE.md).
The licences do not grant trademark rights and are not a substitute for legal review.
