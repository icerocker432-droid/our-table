// Light projection of a compendium record used by list endpoints, search
// results and the offline bundle. Kept dependency-free so build scripts can
// import it without opening the database.

function pick(sources, limit) {
  return Array.isArray(sources) ? sources.slice(0, limit) : [];
}

/** @param {any} record Full compendium record. */
export function summarize(record) {
  if (!record) return null;
  const params = Array.isArray(record.params) ? record.params : [];
  const summary = {
    id: record.id,
    slug: record.slug,
    category: record.category,
    title: record.title,
    titleEn: record.titleEn || '',
    url: record.url,
    sources: pick(record.sources, 3),
    image: record.image || '',
    params: params.map((param) => ({ label: param.label, text: param.text })),
    editorial: record.editorial || '',
    ...(record.damageText ? { damageText: record.damageText } : {}),
    ...(record.damageDice ? { damageDice: record.damageDice } : {}),
  };

  if (record.spell) {
    summary.meta = {
      level: record.spell.level,
      school: record.spell.school,
      classes: record.spell.classes || [],
      concentration: Boolean(record.spell.concentration),
      ritual: Boolean(record.spell.ritual),
    };
    summary.tagline =
      record.spell.level === 0
        ? `Заговор · ${record.spell.school || ''}`
        : `${record.spell.level} уровень · ${record.spell.school || ''}`;
  } else if (record.monster) {
    summary.meta = {
      cr: record.monster.cr,
      type: record.monster.type,
      size: record.monster.size,
      ac: record.monster.ac,
      hp: record.monster.hp,
    };
    summary.tagline = [record.monster.size, record.monster.type, `ОП ${record.monster.cr ?? '—'}`]
      .filter(Boolean)
      .join(' · ');
  } else if (record.item) {
    summary.meta = {
      type: record.item.type,
      rarity: record.item.rarity,
      attunement: record.item.attunement,
    };
    summary.tagline = [record.item.type, record.item.rarity].filter(Boolean).join(' · ');
  } else {
    const first = params.find((param) => param.text);
    summary.tagline = first ? first.text : '';
  }

  return summary;
}
