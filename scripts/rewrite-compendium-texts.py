#!/usr/bin/env python3
"""Replace copied compendium prose with Our Table's original editorial text.

This is a clean-room *editorial* rewrite, not a synonym shuffler: original
sentences are composed from structured facts (names, levels, stats, dice) and
all scraped HTML/prose is discarded. Mechanics that need exact wording are left
for the DM to edit in the app or to consult in a licensed rulebook.

Usage:
  python scripts/rewrite-compendium-texts.py --input <scraped-dir> --output <dir>

The source backup is deliberately kept outside the project distribution.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
from pathlib import Path
from typing import Any

CATEGORIES = [
    "spells",
    "monsters",
    "items",
    "equipment",
    "feats",
    "backgrounds",
    "species",
    "classes",
    "glossary",
]

DICE = re.compile(r"(?<![A-Za-zА-Яа-я0-9])(\d*)\s*([кd])\s*(\d+)", re.I)
EDITION = "our-table-original-2026-12"


def stable(text: str, count: int) -> int:
    return int(hashlib.sha1(text.encode("utf-8")).hexdigest()[:8], 16) % count


def esc(value: Any) -> str:
    return html.escape(str(value or ""), quote=True)


def plain(fragment: Any) -> str:
    value = re.sub(r"<[^>]+>", " ", str(fragment or ""))
    return re.sub(r"\s+", " ", html.unescape(value)).strip()


def para(text: str) -> str:
    return f"<p>{text}</p>"


def dice_list(fragment: Any) -> list[str]:
    out: list[str] = []
    for count, _kind, sides in DICE.findall(plain(fragment)):
        if sides == "20":
            continue
        value = f"{count or '1'}d{sides}"
        if value not in out:
            out.append(value)
    return out


def simple_param(label: str, text: str, limit: int = 240) -> dict[str, str] | None:
    value = plain(text)
    if not value or len(value) > limit:
        return None
    return {"label": label, "text": value, "html": esc(value), "className": ""}


def snippet(name: str, old_html: str, subject: str) -> str:
    """An original rule reminder using only the name and numeric dice facts."""
    dice = dice_list(old_html)
    n = stable(name, 3)
    if dice:
        rolls = ", ".join(dice[:4])
        variants = [
            f"При этом приёме в дело вступают кости {rolls}. Ведущий выбирает цели, разрешает защиту и добавляет уместные модификаторы.",
            f"Для расчёта последствий понадобятся кости {rolls}; остальные детали разрешаются в рамках текущей сцены.",
            f"У этого приёма есть готовая формула урона: {rolls}. Перед броском уточните цель и обстоятельства, затем опишите результат.",
        ]
        return para(f"<strong>{esc(name)}.</strong> {variants[n]}")
    if re.search(r"атак|удар|выстрел|оружи", plain(old_html), re.I):
        return para(
            f"<strong>{esc(name)}.</strong> {subject} переходит к нападению: ведущий описывает замах, дистанцию и исход столкновения."
        )
    return para(
        f"<strong>{esc(name)}.</strong> Особая черта в арсенале: {subject} использует её в подходящий момент, а ведущий объявляет последствия."
    )


SCHOOL_FLAVOR = {
    "Воплощение": "Сырая стихия подчиняется воле заклинателя и обрушивается на цель.",
    "Ограждение": "Вокруг героя или союзника смыкается невидимый защитный контур.",
    "Прорицание": "Покров неизвестности на миг становится тоньше, открывая подсказку.",
    "Очарование": "Чужое внимание и воля на время попадают под мягкую, но настойчивую власть.",
    "Иллюзия": "Пространство рябит, как отражение в воде, и показывает то, чего нет.",
    "Вызов": "Граница между слоями мира раскрывается и пропускает наружу движение или сущность.",
    "Некромантия": "Грань между живым и мёртвым дрожит, отзываясь холодом на произнесённые слова.",
    "Преобразование": "Материя и плоть послушно меняют очертания, подчиняясь новой форме.",
}


def rewrite_spells(rec: dict[str, Any]) -> dict[str, Any]:
    title = rec["title"]
    spell = rec.get("spell") or {}
    old_description = rec.get("descriptionHtml", "")
    old_text = " ".join([plain(old_description), *[plain(p.get("text")) for p in rec.get("params", [])]])
    dice = dice_list(old_description)
    level = spell.get("level", 0)
    school = spell.get("school") or "матическая школа"
    flavor = SCHOOL_FLAVOR.get(school, "Заклинатель направляет поток силы и придаёт ему нужную форму.")
    level_words = "Заговор" if level == 0 else f"Заклинание {level}-го круга"
    outcome: list[str] = []
    if dice:
        outcome.append(f"В механике различима кость урона {', '.join(dice[:3])}.")
    if re.search(r"бросок атаки|атакой заклинани|дальнобойн.{0,12}атак", old_text, re.I):
        outcome.append("Чтобы попасть, потребуется бросок атаки.")
    if re.search(r"спасброс", old_text, re.I):
        outcome.append("Цель может сопротивляться спасброском.")
    if not outcome:
        outcome.append("Заклинание работает без отдельной формулы урона: его эффект раскрывает мастер.")
    opener = [
        "В руках умелого героя этот приём превращается в маленькое чудо.",
        "Опытный заклинатель узнаёт этот рисунок силы с первого взгляда.",
        "Этот приём занимает почётное место в дорожной книге любого чародея.",
    ][stable(title, 3)]
    meta = []
    for key, fallback in [("castTime", "время сотворения"), ("range", "дистанцию"), ("duration", "длительность")]:
        value = plain(spell.get(key))
        if len(value) > 75:
            value = re.split(r",|;| когда | если | — ", value, maxsplit=1)[0].strip()
        if value:
            meta.append(value)
    details = f" При сотворении учитывают {', '.join(meta)}." if meta else ""
    rec["descriptionHtml"] = para(
        f"<strong>{esc(title)}</strong> — {esc(level_words.lower())}, школа «{esc(school)}». {esc(flavor)} {esc(opener)} "
        + esc(" ".join(outcome))
        + esc(details)
    )
    # Structured spell metadata is factual; long trigger prose is shortened.
    for key in ["castTime", "range", "duration"]:
        value = plain(spell.get(key))
        if len(value) > 80:
            spell[key] = re.split(r",|;| когда | если | — ", value, maxsplit=1)[0].strip()
    if "components" in spell:
        comp = plain(spell.get("components"))
        letters = [x for x in ("В", "С", "М") if re.search(rf"(^|[, ]){x}([, ]|$)", comp)]
        if letters:
            spell["components"] = ", ".join(letters)
    if spell.get("higherLevelsHtml"):
        spell["higherLevelsHtml"] = para(
            "Ячейка более высокого круга усиливает заклинание. Конкретную прибавку ведущий определяет по доступной ему редакции правил."
        )
    # Keep only short factual rows from the scraped parameter list.
    params = []
    for p in rec.get("params", []):
        label = (p.get("label") or "").strip()
        text = plain(p.get("text"))
        if label:
            ok = simple_param(label, text, 230)
        else:
            ok = simple_param("", text, 64)
        if ok:
            params.append(ok)
    rec["params"] = params
    if dice:
        rec["damageDice"] = dice[0]
    rec["spell"] = spell
    return rec


MONSTER_FLAVOR = {
    "Аберрация": "Его облик нарушает привычные законы природы и вызывает смутное беспокойство.",
    "Зверь": "Оно следует древним инстинктам и хорошо читает поведение добычи.",
    "Небожитель": "От него исходит спокойное сияние иного плана бытия.",
    "Дракон": "Чешуя, стать и гордая осанка сразу выдают древнее происхождение.",
    "Элементаль": "Сама стихия обрела волю и движется, повинуясь ей одной.",
    "Фея": "В его повадках чувствуется переменчивая логика волшебного двора.",
    "Исчадие": "Жар тёмного пламени и неестественная тень выдают его природу.",
    "Великан": "Одного его шага достаточно, чтобы земля под ногами вздрогнула.",
    "Гуманоид": "Он способен говорить, хитрить и сражаться так же изобретательно, как герои.",
    "Конструкт": "Магия и труд мастеров соединили материал в послушное механическое тело.",
    "Монстр": "Его вид не похож ни на один из знакомых обитателей обжитых земель.",
    "Растение": "Оно укоренено в природе и отвечает на угрозу по-своему, не по-звериному.",
    "Слизь": "Оно бесформенно, беззвучно и не ведает страха.",
    "Нежить": "Смерть не оборвала его существование, а лишь изменила правила игры.",
}


def rewrite_monsters(rec: dict[str, Any]) -> dict[str, Any]:
    title = rec["title"]
    monster = rec.get("monster") or {}
    mtype = monster.get("type") or "существо"
    size = monster.get("size") or ""
    alignment = monster.get("alignment") or ""
    flavor = MONSTER_FLAVOR.get(mtype, "Встреча с ним обещает героям настоящее испытание.")
    opening = [
        "Перед героями предстаёт противник, которого лучше сначала изучить, а уже потом дразнить.",
        "Опытный следопыт сразу отличит его по силуэту, повадкам и едва заметным следам.",
        "Такие создания редко появляются в спокойных местах, а встреча с ними запоминается надолго.",
    ][stable(title, 3)]
    bits = [f"<strong>{esc(title)}</strong> — {esc(str(size).lower())} {esc(str(mtype).lower())}."]
    if alignment:
        bits.append(f"Мировоззрение: {esc(alignment)}.")
    bits.extend([esc(flavor), esc(opening)])
    for key in ["traits", "actions", "bonusActions", "reactions", "legendaryActions", "lairActions"]:
        entries = monster.get(key)
        if not isinstance(entries, list):
            continue
        for entry in entries:
            if isinstance(entry, dict) and (entry.get("name") or entry.get("html")):
                entry["html"] = snippet(str(entry.get("name") or "Приём"), str(entry.get("html") or ""), title)
    if monster.get("legendaryIntro"):
        monster["legendaryIntro"] = (
            "Легендарное существо действует вне обычной очереди ходов. Ведущий объявляет момент, когда противник использует особый поступок."
        )
    cr = monster.get("cr")
    ac = monster.get("ac")
    hp = monster.get("hp")
    stats = []
    if cr is not None:
        stats.append(f"опасность {cr}")
    if ac is not None:
        stats.append(f"класс защиты {ac}")
    if hp is not None:
        stats.append(f"запас здоровья {hp}")
    if stats:
        bits.append("Игровые ориентиры: " + ", ".join(stats) + ".")
    rec["descriptionHtml"] = "".join(f"<p>{piece}</p>" if not piece.startswith("<p>") else piece for piece in bits)
    params = []
    for p in rec.get("params", []):
        ok = simple_param(p.get("label") or "", p.get("text") or "", 230)
        if ok:
            params.append(ok)
    rec["params"] = params
    rec["monster"] = monster
    return rec


RARITY_FLAVOR = {
    "обычный": "Негромкая магия делает его надёжным спутником в дороге.",
    "необычный": "В его отделке чувствуется рука мастера, а сила проявляется в нужный миг.",
    "редкий": "Подобные вещи редко задерживаются на одном месте: за ними начинается охота.",
    "очень редкий": "Это сокровище из старых сказаний, способное изменить судьбу целой экспедиции.",
    "легендарный": "О нём слагают песни, а всякая встреча с ним становится главой хроники.",
    "артефакт": "Его происхождение теряется в мифах, и даже мудрецы спорят о пределах его силы.",
    "варьируется": "Сила предмета меняется от экземпляра к экземпляру и раскрывается в игре.",
}


def rewrite_items(rec: dict[str, Any]) -> dict[str, Any]:
    item = rec.get("item") or {}
    title = rec["title"]
    kind = item.get("type") or "волшебный предмет"
    rarity = str(item.get("rarity") or "").strip()
    flavor = RARITY_FLAVOR.get(rarity.lower(), "Предмет несёт на себе отпечаток волшебства и ждёт достойного владельца.")
    attune = item.get("attunement")
    need = ""
    if attune:
        need = " Чтобы раскрыть все свойства, владельцу потребуется настроиться на него." if attune is not True else " Для использования требуется настройка."
    opener = [
        "Он выглядит скромно, пока не окажется в руках того, кто умеет слушать тихий звон его чар.",
        "Старые трактирные истории любят упоминать такие вещи — правда, не всегда помнят их настоящие свойства.",
        "В описи сокровищницы он занимает одну строчку, но за ней стоят чужие дороги и рискованные сделки.",
    ][stable(title, 3)]
    rec["descriptionHtml"] = para(
        f"<strong>{esc(title)}</strong> — {esc(str(kind).lower())}. {esc(flavor)} {esc(opener)}{esc(need)}"
    )
    params = []
    for p in rec.get("params", []):
        text = plain(p.get("text"))
        label = (p.get("label") or "").strip()
        if not label and len(text) > 95:
            continue
        ok = simple_param(label, text, 160)
        if ok:
            params.append(ok)
    rec["params"] = params
    rec["item"] = item
    return rec


def rewrite_equipment(rec: dict[str, Any]) -> dict[str, Any]:
    title = rec["title"]
    old_params = rec.get("params", [])
    kind = plain(old_params[0].get("text")) if old_params else "снаряжение"
    # A few equipment dumps start with a whole rules section instead of a type.
    # Never copy such a fragment into the original blurb.
    if not kind or len(kind) > 95 or ". " in kind:
        kind = "предмет снаряжения"
    damage_row = next((p for p in old_params if (p.get("label") or "").lower() == "урон"), None)
    damage_text = plain(damage_row.get("text")) if damage_row else ""
    params: list[dict[str, str]] = []
    if old_params:
        first = simple_param("", old_params[0].get("text"), 95)
        if first:
            params.append(first)
    for index, p in enumerate(old_params[1:], start=1):
        label = (p.get("label") or "").strip()
        old_text = plain(p.get("text"))
        if label:
            ok = simple_param(label, old_text, 220)
            if ok:
                params.append(ok)
            continue
        if not old_text:
            continue
        # Equipment properties are individual rules: keep their short name and
        # replace the copied explanation with an original reminder.
        prop_name = re.split(r"\s*[.:]\s*|\s+[—–-]\s+", old_text, maxsplit=1)[0].strip(" .:")
        if 1 <= len(prop_name) <= 45:
            extra = dice_list(old_text)
            tail = f" Для расчёта подойдут кости {', '.join(extra[:3])}." if extra else " Точное правило свойства ведущий применяет по обстановке."
            value = f"{prop_name}. {tail.strip()}"
            params.append(simple_param("", value, 230) or {"label": "", "text": value, "html": esc(value), "className": ""})
    rec["params"] = [p for p in params if p]
    weaponish = bool(re.search(r"оружи", kind, re.I))
    flavor = "В походе такая вещь должна быть под рукой: от неё зависит, кто вернётся к костру с добычей." if weaponish else "Дорожный быт искателя приключений немыслим без надёжных мелочей."
    damage_sentence = f" Базовый урон — {damage_text}." if damage_text else ""
    rec["descriptionHtml"] = para(
        f"<strong>{esc(title)}</strong> — {esc(kind.lower())}. {esc(flavor)}{esc(damage_sentence)}"
    )
    if damage_row:
        rec["damageText"] = damage_text
        dice = dice_list(damage_text)
        if dice:
            rec["damageDice"] = dice[0]
    for feature in rec.get("features", []):
        if isinstance(feature, dict):
            nm = feature.get("name") or feature.get("title") or "Свойство"
            feature["html"] = snippet(str(nm), str(feature.get("html") or ""), title)
    return rec


def trait_style(name: str, subject: str, old_html: str = "") -> str:
    dice = dice_list(old_html)
    variants = [
        f"<strong>{esc(name)}.</strong> Эта грань характера {esc(subject)} проявляется в подходящий момент и помогает герою переломить ситуацию.",
        f"<strong>{esc(name)}.</strong> Особенность раскрывает ещё одну сторону {esc(subject)}: ведущий и игрок вместе описывают, как она меняет исход сцены.",
        f"<strong>{esc(name)}.</strong> Стоит держать её под рукой — в нужный ход она становится козырем {esc(subject)}.",
    ]
    if dice:
        return para(variants[0] + f" Для расчёта урона или эффекта пригодятся кости {', '.join(dice[:4])}.")
    return para(variants[stable(name, 3)])


def rewrite_feats(rec: dict[str, Any]) -> dict[str, Any]:
    title = rec["title"]
    old_params = rec.get("params", [])
    kind = plain(old_params[0].get("text")) if old_params else "черта"
    # Keep only the short category name; requirement prose is not carried over.
    kind = re.split(r"\s*\(", kind, maxsplit=1)[0].strip()
    features = rec.get("features") or []
    names = [str(f.get("name")) for f in features if isinstance(f, dict) and f.get("name")]
    for feature in features:
        if isinstance(feature, dict):
            nm = str(feature.get("name") or "Грань таланта")
            feature["html"] = trait_style(nm, f"героя с чертой «{title}»", str(feature.get("html") or ""))
    rec["features"] = features
    list_text = (" Среди её граней: " + ", ".join(f"«{x}»" for x in names[:5]) + ".") if names else ""
    rec["descriptionHtml"] = para(
        f"<strong>{esc(title)}</strong> — {esc(kind.lower())}. За этим названием стоит особый дар, который отличает героя от прочих искателей приключений.{esc(list_text)} "
        "Как именно проявится дар в решающий миг, подскажут воображение и решения ведущего."
    )
    # Feat params are only prose in the old dump; do not carry them over.
    rec["params"] = [simple_param("Тип", kind, 80)] if kind else []
    return rec


def rewrite_backgrounds(rec: dict[str, Any]) -> dict[str, Any]:
    title = rec["title"]
    params = []
    for p in rec.get("params", []):
        label = (p.get("label") or "").strip()
        if not label:
            continue
        ok = simple_param(label, p.get("text") or "", 260)
        if ok:
            params.append(ok)
    lookup = {p["label"].lower(): p["text"] for p in params}
    bits = [f"<strong>{esc(title)}</strong> — предыстория героя, его память о прежней жизни до первой большой авантюры."]
    if lookup.get("навыки"):
        bits.append(f"Прежние занятия дали владение навыками: {esc(lookup['навыки'])}.")
    if lookup.get("инструменты"):
        bits.append(f"С собой герой приносит знание инструментов: {esc(lookup['инструменты'])}.")
    if lookup.get("черта"):
        bits.append(f"История закалила его и подарила черту «{esc(lookup['черта'])}».")
    bits.append(
        [
            "Спросите героя, какая встреча изменила его взгляды и почему он снова отправился в путь.",
            "Вспомните, кто научил его ремеслу и какой долг остался неоплаченным.",
            "Подумайте, какие привычки прошлого герой возьмёт с собой в подземелье.",
        ][stable(title, 3)]
    )
    rec["descriptionHtml"] = "".join(f"<p>{x}</p>" for x in bits)
    for feature in rec.get("features", []):
        if isinstance(feature, dict):
            nm = feature.get("name") or feature.get("title") or "Особенность"
            feature["html"] = trait_style(str(nm), f"героя с предысторией «{title}»", str(feature.get("html") or ""))
    rec["params"] = params
    return rec


def rewrite_species(rec: dict[str, Any]) -> dict[str, Any]:
    title = rec["title"]
    params = []
    for p in rec.get("params", []):
        ok = simple_param((p.get("label") or "").strip(), p.get("text") or "", 150)
        if ok:
            params.append(ok)
    old_features = rec.get("features") or []
    # Continuation fragments with no name belong to the previous lineage trait.
    grouped: list[dict[str, Any]] = []
    for f in old_features:
        if not isinstance(f, dict):
            continue
        nm = plain(f.get("name"))
        if nm:
            grouped.append({"name": nm, "html": str(f.get("html") or "")})
        elif grouped:
            grouped[-1]["html"] += str(f.get("html") or "")
    unique: list[dict[str, Any]] = []
    seen: set[str] = set()
    for f in grouped:
        key = f["name"].lower()
        if key in seen:
            continue
        seen.add(key)
        unique.append({"name": f["name"], "html": trait_style(f["name"], f"представителя вида «{title}»", f["html"])})
    rec["features"] = unique
    names = ", ".join(f"«{x['name']}»" for x in unique)
    rec["descriptionHtml"] = para(
        f"<strong>{esc(title)}</strong> — один из народов мира, со своим характером, обычаями и взглядом на приключения. "
        f"Его врождённые дары — {esc(names)}. Наследие вида заметно в манерах героя и подсказывает, как он поведёт себя в незнакомых землях."
    )
    rec["params"] = params
    return rec


def rewrite_classes(rec: dict[str, Any]) -> dict[str, Any]:
    title = rec["title"]
    info = rec.get("classInfo") or {}
    old_subtitle = plain(info.get("subtitle"))
    info["subtitle"] = f"Герой-{title.lower()}: собственный путь к мастерству, риску и славе."
    rec["descriptionHtml"] = para(
        f"<strong>{esc(title)}</strong> — один из главных путей искателя приключений. "
        "Он задаёт набор умений, которыми герой пользуется в путешествии и бою. Ниже сохранены названия и уровни умений, а описания пересказаны для вдохновения."
    )
    for feature in info.get("baseFeatures") or []:
        if not isinstance(feature, dict):
            continue
        ftitle = str(feature.get("title") or "Умение класса")
        old_html = str(feature.get("html") or "")
        dice = dice_list(old_html)
        extra = f" Кости для расчёта: {', '.join(dice[:4])}." if dice else ""
        feature["html"] = para(
            f"<strong>{esc(ftitle)}.</strong> {esc(title)} получает новый приём по мере роста мастерства.{esc(extra)} "
            "В игре умение применяют в подходящий момент; ведущий уточняет условия и последствия."
        )
    for subclass in info.get("subclasses") or []:
        if not isinstance(subclass, dict):
            continue
        sname = str(subclass.get("name") or "Подкласс")
        for feature in subclass.get("features") or []:
            if not isinstance(feature, dict):
                continue
            ftitle = str(feature.get("title") or "Умение подкласса")
            dice = dice_list(str(feature.get("html") or ""))
            extra = f" Кости для расчёта: {', '.join(dice[:4])}." if dice else ""
            feature["html"] = para(
                f"<strong>{esc(ftitle)}.</strong> Путь «{esc(sname)}» открывает особый способ применения сил — {esc(title)} находит свой собственный стиль.{esc(extra)}"
            )
    rec["classInfo"] = info
    return rec


def rewrite_glossary(rec: dict[str, Any]) -> dict[str, Any]:
    title = rec["title"]
    variants = [
        f"<strong>{esc(title)}</strong> — понятие из настольной игры, с которым герой сталкивается во время сцены или хода. Оно помогает ведущему и игрокам говорить об одном и том же простыми словами.",
        f"<strong>{esc(title)}</strong> — термин дорожных правил. Держите его под рукой, когда действие персонажа требует общей мерки для стола.",
        f"<strong>{esc(title)}</strong> — игровая условность, которая делает приключение понятнее. Мастер объявляет, когда она вступает в силу, и описывает результат.",
    ]
    rec["descriptionHtml"] = para(variants[stable(title, 3)] + " Точные детали лучше сверять с доступной редакцией правил.")
    rec["params"] = []
    return rec


REWRITERS = {
    "spells": rewrite_spells,
    "monsters": rewrite_monsters,
    "items": rewrite_items,
    "equipment": rewrite_equipment,
    "feats": rewrite_feats,
    "backgrounds": rewrite_backgrounds,
    "species": rewrite_species,
    "classes": rewrite_classes,
    "glossary": rewrite_glossary,
}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--output", required=True)
    args = ap.parse_args()
    src, out = Path(args.input), Path(args.output)
    out.mkdir(parents=True, exist_ok=True)
    search_entries: list[dict[str, str]] = []
    counts: dict[str, int] = {}
    for category in CATEGORIES:
        records = json.loads((src / f"{category}.json").read_text(encoding="utf-8"))
        rewritten = []
        for original in records:
            rec = json.loads(json.dumps(original))
            rw = REWRITERS[category](rec)
            rw["editorial"] = EDITION
            rw["params"] = [p for p in (rw.get("params") or []) if isinstance(p, dict) and p.get("text")]
            for key in list(rw):
                if key in {"sourceUrl", "filters", "descriptionEn", "paramsEn", "featuresEn", "monsterEn", "spellEn", "itemEn", "higherLevelsEn", "taglineEn"}:
                    rw.pop(key, None)
            rewritten.append(rw)
            tagline = ""
            if category == "spells":
                sp = rw.get("spell") or {}
                tagline = f"{'Заговор' if sp.get('level') == 0 else str(sp.get('level')) + ' уровень'} · {sp.get('school','')}"
            elif category == "monsters":
                mo = rw.get("monster") or {}
                tagline = " · ".join(str(x) for x in [mo.get("size"), mo.get("type"), "ОП " + str(mo.get("cr") or "—")] if x)
            elif category == "items":
                it = rw.get("item") or {}
                tagline = " · ".join(str(x) for x in [it.get("type"), it.get("rarity")] if x)
            elif rw.get("params"):
                tagline = next((p["text"] for p in rw["params"] if p.get("text")), "")
            search_entries.append({"id": rw["id"], "c": category, "t": rw["title"], "e": rw.get("titleEn", ""), "s": tagline})
        (out / f"{category}.json").write_text(json.dumps(rewritten, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        # Facets only contain short filter values; keep original enums.
        (out / f"{category}.facets.json").write_bytes((src / f"{category}.facets.json").read_bytes())
        counts[category] = len(rewritten)
    meta = json.loads((src / "meta.json").read_text(encoding="utf-8"))
    meta.update({"generatedAt": "2026-12-22T00:00:00.000Z", "builtAt": "2026-12-22T00:00:00.000Z", "source": "Our Table original editorial retellings", "editorial": EDITION, "total": len(search_entries), "categories": [{"category": k, "count": v} for k, v in counts.items()]})
    (out / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    (out / "search-index.json").write_text(json.dumps(search_entries, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(json.dumps({"records": len(search_entries), "categories": counts, "edition": EDITION}, ensure_ascii=False))


if __name__ == "__main__":
    main()
