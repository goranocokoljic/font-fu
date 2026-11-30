import { afterEach, describe, expect, it } from 'vitest';
import { computed } from 'vue';
import {
  CATALOGS,
  FALLBACK_LOCALE,
  LOCALES,
  errorCode,
  errorMessage,
  errorParts,
  formatDate,
  formatNumber,
  locale,
  resolveLocale,
  setLocale,
  t,
  type Catalog,
  type MessageKey,
  type PluralForms,
} from '.';
import { renderErrorMessage } from '../api/errorKeys';
import { ERROR_KEYS, type ApiError, type ErrorKey } from '../api/types';

type Entry = string | PluralForms | Catalog;

const PLURAL_FORMS = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);

function isPlural(value: Entry): value is PluralForms {
  return (
    typeof value === 'object' &&
    typeof (value as PluralForms).other === 'string' &&
    Object.keys(value).every((k) => PLURAL_FORMS.has(k))
  );
}

/** Every message as `dotted.key → text` (a plural's forms joined, for its placeholders). */
function flatten(catalog: Catalog, prefix = ''): Map<string, { plural: boolean; text: string }> {
  const out = new Map<string, { plural: boolean; text: string }>();
  for (const [k, v] of Object.entries(catalog)) {
    const key = `${prefix}${k}`;
    if (typeof v === 'string') out.set(key, { plural: false, text: v });
    else if (isPlural(v)) out.set(key, { plural: true, text: Object.values(v).join(' ') });
    else for (const [ik, iv] of flatten(v, `${key}.`)) out.set(ik, iv);
  }
  return out;
}

const placeholders = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();

/** The keys of `en.json` that `catalog` lacks, and the ones it has that English does not. */
function compare(catalog: Catalog) {
  const en = flatten(CATALOGS[FALLBACK_LOCALE]);
  const other = flatten(catalog);
  return {
    missing: [...en.keys()].filter((k) => !other.has(k)),
    extra: [...other.keys()].filter((k) => !en.has(k)),
    shape: [...en.entries()]
      .filter(([k, v]) => other.has(k) && other.get(k)!.plural !== v.plural)
      .map(([k]) => k),
    placeholders: [...en.entries()]
      .filter(
        ([k, v]) =>
          other.has(k) && placeholders(other.get(k)!.text).join() !== placeholders(v.text).join(),
      )
      .map(([k]) => k),
  };
}

/**
 * The counted messages of `catalog` (for locale `tag`) whose forms are not the ones
 * `Intl.PluralRules` names for the language (`zero` may be added): `missing` and
 * `needless`, as `key: form`.
 */
function pluralForms(tag: string, catalog: Catalog) {
  const wanted = new Set<string>(new Intl.PluralRules(tag).resolvedOptions().pluralCategories);
  const missing: string[] = [];
  const needless: string[] = [];
  const walk = (node: Catalog, prefix: string) => {
    for (const [k, v] of Object.entries(node)) {
      if (typeof v === 'string') continue;
      const key = `${prefix}${k}`;
      if (!isPlural(v)) {
        walk(v as Catalog, `${key}.`);
        continue;
      }
      const given = Object.keys(v);
      for (const form of wanted) if (!given.includes(form)) missing.push(`${key}: ${form}`);
      for (const form of given)
        if (form !== 'zero' && !wanted.has(form)) needless.push(`${key}: ${form}`);
    }
  };
  walk(catalog, '');
  return { missing, needless };
}

afterEach(() => setLocale('en'));

describe('locale catalogs', () => {
  it('ship English and a second locale', () => {
    expect(LOCALES).toContain('en');
    expect(LOCALES.length).toBeGreaterThanOrEqual(2);
  });

  it('the comparison reports a missing key, an extra key and a plural that is not one', () => {
    const report = compare({
      meta: { name: 'Test' },
      app: { nope: 'x' },
      shell: { tray: { active: 'not counted' } },
    });
    expect(report.missing).toContain('app.name');
    expect(report.missing).toContain('common.close');
    expect(report.extra).toEqual(['app.nope']);
    expect(report.shape).toEqual(['shell.tray.active']);
  });

  it('the plural check reports a missing and a needless form by key', () => {
    const catalog = {
      a: { one: '{count} x', other: '{count} x' },
      b: { group: { zero: 'none', one: '{count}', few: '{count}', other: '{count}' } },
      c: { one: '{count}', few: '{count}', many: '{count}', other: '{count}' },
    };
    expect(pluralForms('hr', catalog)).toEqual({ missing: ['a: few'], needless: ['c: many'] });
    expect(pluralForms('en', catalog)).toEqual({
      missing: [],
      needless: ['b.group: few', 'c: few', 'c: many'],
    });
    expect(pluralForms('es', { a: { one: '{count}', other: '{count}' } }).missing).toEqual([
      'a: many',
    ]);
  });

  for (const tag of Object.keys(CATALOGS)) {
    it(`${tag} gives every counted message exactly the forms its language's plural rule names`, () => {
      expect(pluralForms(tag, CATALOGS[tag])).toEqual({ missing: [], needless: [] });
    });
  }

  for (const tag of Object.keys(CATALOGS).filter((l) => l !== FALLBACK_LOCALE)) {
    it(`${tag} has every key of en.json, with the same plurals and placeholders`, () => {
      expect(compare(CATALOGS[tag])).toEqual({
        missing: [],
        extra: [],
        shape: [],
        placeholders: [],
      });
    });

    it(`${tag} names itself and is not English`, () => {
      const en = flatten(CATALOGS[FALLBACK_LOCALE]);
      const other = flatten(CATALOGS[tag]);
      const same = [...en.keys()].filter((k) => other.get(k)?.text === en.get(k)?.text);
      // Proper names and words the language shares stay; the rest is translated.
      expect(same.length / en.size).toBeLessThan(0.1);
      expect(typeof (CATALOGS[tag].meta as Catalog).name).toBe('string');
    });
  }
});

/** Every message of `catalog` as `[dotted.key, text]`, each plural form on its own. */
function texts(catalog: Catalog, prefix = ''): [string, string][] {
  return Object.entries(catalog).flatMap(([k, v]): [string, string][] =>
    typeof v === 'string' ? [[`${prefix}${k}`, v]] : texts(v as Catalog, `${prefix}${k}.`),
  );
}

describe('French (E59.7)', () => {
  const NNBSP = '\u202F';
  const fr = texts(CATALOGS.fr!);
  afterEach(() => setLocale('en'));

  it('puts a narrow no-break space before ; : ? ! and inside « »', () => {
    // A mark that ends a word: a space or the end follows ("U+4??." and "https://" are no such mark).
    const bad = fr.filter(
      ([, text]) =>
        /(?<!\u202F)[;:?!](?=\s|$)/u.test(text) ||
        /«(?!\u202F)|(?<!\u202F)»/u.test(text) ||
        /[\u0020\u00A0][;:?!»]|«[\u0020\u00A0]/u.test(text),
    );
    expect(bad).toEqual([]);
    expect(
      fr.some(([, text]) => text.includes(`«${NNBSP}`)),
      'the check sees quotes',
    ).toBe(true);
    expect(
      fr.some(([, text]) => text.includes(`${NNBSP}:`)),
      'the check sees colons',
    ).toBe(true);
  });

  it('writes the apostrophe ’ and quotes with « », never straight or English quotes, and no !', () => {
    expect(fr.filter(([, text]) => /['"“”‘]/.test(text))).toEqual([]);
    expect(fr.filter(([, text]) => text.includes('!'))).toEqual([]);
    expect(fr.some(([, text]) => text.includes('’'))).toBe(true);
  });

  it('says the glossary words (police, graisse, doublon, étiquette …), not the English ones', () => {
    // Names stay English (the glossary's "Never translated"): the app, services, licenses, the CLI.
    const names =
      /\{\w+\}|Font Fu|Font Switch|Adobe Fonts|fonts\.adobe\.com|\w+ Font Licen[cs]e|fm duplicates/g;
    const all = fr.map(([, text]) => text.replace(names, '')).join('\n');
    // "face": one face of a family is a "style" in the glossary (fr), never "face".
    for (const english of [
      /\bfonts?\b/i,
      /\bfaces?\b/i,
      /\bweight\b/i,
      /\bduplicates?\b/i,
      /\btags?\b/i,
    ])
      expect(all, String(english)).not.toMatch(english);
    for (const word of [
      'police',
      'graisse',
      'doublon',
      'étiquette',
      'fonderie',
      'approche',
      'interligne',
    ])
      expect(all, word).toContain(word);
  });

  it('counts 0 and 1 as one, a whole million as many, the rest as other', () => {
    setLocale('fr');
    expect(t('sources.fonts', { count: 0 })).toBe('0 police');
    expect(t('sources.fonts', { count: 1 })).toBe('1 police');
    expect(t('sources.fonts', { count: 2 })).toBe('2 polices');
    expect(t('sources.fonts', { count: 1_000_000 })).toBe(`1${NNBSP}000${NNBSP}000 de polices`);
    // Where English gives a zero form, French gives one too, and it wins for 0.
    expect(t('shell.tray.active', { count: 0 })).toBe('Aucune police active');
  });
});

describe('Italian (E59.8)', () => {
  const itTexts = texts(CATALOGS.it!);
  afterEach(() => setLocale('en'));

  it('writes the apostrophe ’ and quotes with « », never straight or English quotes, and no !', () => {
    expect(itTexts.filter(([, text]) => /['"“”‘]/.test(text))).toEqual([]);
    expect(itTexts.filter(([, text]) => text.includes('!'))).toEqual([]);
    expect(itTexts.some(([, text]) => text.includes('’'))).toBe(true);
    expect(itTexts.some(([, text]) => text.includes('«'))).toBe(true);
  });

  it('says the glossary words (font, stile, peso, duplicato, cartella …), not the English ones', () => {
    // Names stay English (the glossary's "Never translated"): the app, services, licenses, the
    // CLI, and the MCP argument names (`folder`, `keep_folder`) an error message quotes.
    const names =
      /\{\w+\}|Font Fu|Font Switch|Adobe Fonts|fonts\.adobe\.com|\w+ Font Licen[cs]e|Apache License|fm duplicates|source_id o folder|source_id, folder|\w+_folder/g;
    const all = itTexts.map(([, text]) => text.replace(names, '')).join('\n');
    // "font", "tag", "set", "kerning", "tracking", "specimen" are the glossary's Italian (†);
    // one face of a family is a "stile", never "face".
    for (const english of [
      /\bfaces?\b/i,
      /\bweights?\b/i,
      /\bwidths?\b/i,
      /\bduplicates?\b/i,
      /\bfolders?\b/i,
      /\blibrary\b/i,
      /\bcollections?\b/i,
      /\bglyphs?\b/i,
      /\bfoundr(y|ies)\b/i,
      /\blicen[cs]es?\b/i,
      /\bline height\b/i,
      /\bwaterfall\b/i,
      // Every other glossary row whose Italian cell has no †.
      /\bfamil(y|ies)\b/i,
      /\bstyles?\b/i,
      /\btypefaces?\b/i,
      /\bcharacters?\b/i,
      /\bligatures?\b/i,
      /\b(axis|axes)\b/i,
      /\bpangrams?\b/i,
      /\bcatalogs?\b/i,
      /\b(de)?activat(e|es|ed|ing|ion)\b/i,
      /\bkeepers?\b/i,
      /\bspecimens\b/i,
    ])
      expect(all, String(english)).not.toMatch(english);
    for (const word of [
      'font',
      'stile',
      'peso',
      'larghezza',
      'raccolta',
      'glifo',
      'duplicat',
      'cartella',
      'libreria',
      'fonderia',
      'licenza',
      'interlinea',
      'cascata',
      'famiglia',
      'carattere',
      'legatur',
      'asse',
      'pangramma',
      'catalogo',
      'attiva',
    ])
      expect(all.toLowerCase(), word).toContain(word);
  });

  it('counts 1 as one, a whole million as many, the rest (0 too) as other', () => {
    setLocale('it');
    expect(t('sources.fonts', { count: 0 })).toBe('0 font');
    expect(t('sources.fonts', { count: 1 })).toBe('1 font');
    expect(t('sources.fonts', { count: 2 })).toBe('2 font');
    expect(t('sources.fonts', { count: 1_000_000 })).toBe('1.000.000 di font');
    // Where English gives a zero form, Italian gives one too, and it wins for 0.
    expect(t('shell.tray.active', { count: 0 })).toBe('Nessun font attivo');
    expect(t('shell.tray.active', { count: 3 })).toBe('3 font attivi');
  });
});

describe('Portuguese (Brazil) (E59.9)', () => {
  const ptTexts = texts(CATALOGS['pt-br']!);
  afterEach(() => setLocale('en'));
  const names =
    /\{\w+\}|Font Fu|Font Switch|Adobe Fonts|Google Fonts|fonts\.adobe\.com|\w+ Font Licen[cs]e|Apache License|`[^`]*`|fm duplicates|source_id ou folder|source_id, folder|source_id|\w+_folder/g;
  const all = ptTexts.map(([, text]) => text.replace(names, '')).join('\n');

  it('keeps only the MCP argument names out of the checks, never a bare English word', () => {
    expect('Adicionar folder…'.replace(names, '')).toContain('folder');
    expect('Ajustar ao ecrã'.replace(names, '')).toContain('ecrã');
    expect('Informe source_id ou folder, não os dois.'.replace(names, '')).not.toMatch(/folder/);
  });

  it('names itself Português (Brasil)', () => {
    expect(CATALOGS['pt-br']!.meta).toEqual({ name: 'Português (Brasil)' });
  });

  it('writes quotes with “ ” and the apostrophe ’, never straight quotes, and no !', () => {
    expect(ptTexts.filter(([, text]) => /['"‘]/.test(text))).toEqual([]);
    expect(ptTexts.filter(([, text]) => text.includes('!'))).toEqual([]);
    expect(ptTexts.some(([, text]) => text.includes('“'))).toBe(true);
  });

  it('is Brazilian: você, the gerund, arquivo, tela, salvar, fonte — never the words of Portugal', () => {
    // A whole word, also when it ends in an accented letter ("ecrã"): `\b` without the u flag
    // sees no boundary after "ã".
    const whole = (source: string) =>
      new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${source})(?![\p{L}\p{N}_])`, 'iu');
    // Each word of Portugal, with a sentence it must catch.
    const european: [RegExp, string][] = [
      [whole('ficheiros?'), 'Abrir o ficheiro'],
      [whole('ecrãs?'), 'Ajustar ao ecrã'],
      [whole('guardar'), 'Guardar'],
      [whole('definições'), 'Definições'],
      [whole('utilizador(es)?'), 'O utilizador'],
      [whole('tipos? de letra'), 'Um tipo de letra'],
      [whole('fundição'), 'Fundição'],
      [whole('etiquetas?'), 'Etiqueta'],
      [whole('eliminar'), 'Eliminar'],
      [whole('transferir'), 'Transferir'],
      // "tu" and its verbs and possessives; Brazil says "você".
      [whole('tu'), 'Escolhe tu'],
      [whole('teu|tua|teus|tuas'), 'A tua pasta'],
      [whole('podes|queres|tens|estás|deves'), 'Podes escolher'],
      // Portugal's "a" + infinitive for the -ing form; Brazil says the gerund.
      [whole('a (carregar|verificar|ativar|procurar|instalar|ler|baixar)'), 'A carregar…'],
    ];
    for (const [pattern, sample] of european) {
      expect(sample, `${pattern} catches its own example`).toMatch(pattern);
      expect(all, String(pattern)).not.toMatch(pattern);
    }
    for (const word of ['você', 'arquivo', 'tela', 'salvar', 'fonte', 'configurações', 'baixar'])
      expect(all.toLowerCase(), word).toContain(word);
    // The gerund: "Carregando…", "Verificando…".
    expect(all).toMatch(/\p{L}+ndo…/u);
  });

  it('says the glossary words (fonte, estilo, peso, duplicata, pasta, fundidora …), not the English ones', () => {
    // "tag", "kerning", "tracking", "tofu" are the glossary's pt-br (†); one face of a family is an
    // "estilo", never "face".
    for (const english of [
      /\bfonts?\b/i,
      /\bfaces?\b/i,
      /\bweights?\b/i,
      /\bwidths?\b/i,
      /\bduplicates?\b/i,
      /\bfolders?\b/i,
      /\blibrary\b/i,
      /\bcollections?\b/i,
      /\bglyphs?\b/i,
      /\bfoundr(y|ies)\b/i,
      /\blicen[cs]es?\b/i,
      /\bline height\b/i,
      /\bwaterfall\b/i,
      /\bfamil(y|ies)\b/i,
      /\bstyles?\b/i,
      /\btypefaces?\b/i,
      /\bcharacters?\b/i,
      /\bligatures?\b/i,
      /\b(axis|axes)\b/i,
      /\bpangrams?\b/i,
      /\bcatalogs?\b/i,
      /\b(de)?activat(e|es|ed|ing|ion)\b/i,
      /\bkeepers?\b/i,
      /\bspecimens?\b/i,
      /\bsets?\b/i,
      /\bfiles?\b/i,
      /\bsettings\b/i,
      // Portugal's and Spain's words for the glossary's terms.
      /\bduplicados\b/i,
      /\bfuentes?\b/i,
      /\bcarpetas?\b/i,
    ])
      expect(all, String(english)).not.toMatch(english);
    for (const word of [
      'fonte',
      'família',
      'estilo',
      'peso',
      'largura',
      'ativar',
      'desativar',
      'coleção',
      'coleção rápida',
      'tag',
      'conjunto',
      'glifo',
      'caractere',
      'ligadura',
      'entrelinha',
      'eixo',
      'cascata',
      'espécime',
      'pangrama',
      'fundidora',
      'licença',
      'duplicata',
      'cópia mantida',
      'biblioteca',
      'pasta',
      'catálogo',
    ])
      expect(all.toLowerCase(), word).toContain(word);
  });

  it('counts 0 and 1 as one, a whole million as many, the rest as other', () => {
    setLocale('pt-br');
    expect(t('sources.fonts', { count: 0 })).toBe('0 fonte');
    expect(t('sources.fonts', { count: 1 })).toBe('1 fonte');
    expect(t('sources.fonts', { count: 2 })).toBe('2 fontes');
    expect(t('sources.fonts', { count: 1_000_000 })).toBe('1.000.000 de fontes');
    // Where English gives a zero form, Portuguese gives one too, and it wins for 0.
    expect(t('shell.tray.active', { count: 0 })).toBe('Nenhuma fonte ativa');
    expect(t('shell.tray.active', { count: 1 })).toBe('1 fonte ativa');
    expect(t('shell.tray.active', { count: 3 })).toBe('3 fontes ativas');
  });
});

describe('Portuguese (Portugal) (E59.15)', () => {
  const ptTexts = texts(CATALOGS['pt-pt']!);
  afterEach(() => setLocale('en'));
  const names =
    /\{\w+\}|Font Fu|Font Switch|Adobe Fonts|Google Fonts|fonts\.adobe\.com|\w+ Font Licen[cs]e|Apache License|`[^`]*`|fm duplicates|source_id ou folder|source_id, folder|source_id|\w+_folder/g;
  const all = ptTexts.map(([, text]) => text.replace(names, '')).join('\n');
  // A whole word, also when it ends in an accented letter ("ecrã", "você"): `\b` without the
  // u flag sees no boundary after "ã".
  const whole = (source: string) =>
    new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${source})(?![\p{L}\p{N}_])`, 'iu');

  it('names itself Português (Portugal)', () => {
    expect(CATALOGS['pt-pt']!.meta).toEqual({ name: 'Português (Portugal)' });
  });

  it('writes quotes with « » and the apostrophe ’, never straight or curly double quotes, and no !', () => {
    expect(ptTexts.filter(([, text]) => /['"‘“”]/.test(text.replace(names, '')))).toEqual([]);
    expect(ptTexts.filter(([, text]) => text.includes('!'))).toEqual([]);
    expect(ptTexts.some(([, text]) => text.includes('«'))).toBe(true);
  });

  it('is European: tu, a + infinitive, ficheiro, ecrã, guardar, tipo de letra — never the words of Brazil', () => {
    // Each word of Brazil, with a sentence it must catch.
    const brazilian: [RegExp, string][] = [
      [whole('arquivos?'), 'Abrir o arquivo'],
      [whole('telas?'), 'Ajustar à tela'],
      [whole('salvar'), 'Salvar'],
      [whole('configurações'), 'Configurações'],
      [whole('usuários?'), 'O usuário'],
      [whole('baixar'), 'Baixar'],
      [whole('excluir'), 'Excluir'],
      [whole('fontes?'), 'Uma fonte'],
      [whole('duplicatas?'), 'Duplicata'],
      [whole('fundidoras?'), 'Fundidora'],
      [whole('tags?'), 'Adicionar tag'],
      [whole('caractere'), 'Um caractere'],
      [whole('registros?'), 'O registro'],
      [whole('equipe'), 'A equipe'],
      [whole('contatos?'), 'O contato'],
      [whole('fato'), 'De fato'],
      [whole('aplicativos?'), 'O aplicativo'],
      // "você"; Portugal says "tu".
      [whole('você|vocês'), 'Você pode'],
      // The gerund for an action under way; Portugal says "a" + infinitive.
      [/\p{L}+(ando|endo|indo)…/u, 'Carregando…'],
      [whole('(está|estão) \\p{L}+(ando|endo|indo)'), 'Está carregando'],
      // Brazil's ê and ô where Portugal writes é and ó.
      [whole('\\p{L}*(ônic|ômic|ômen|gênero|prêmio)\\p{L}*'), 'Gênero'],
    ];
    for (const [pattern, sample] of brazilian) {
      expect(sample, `${pattern} catches its own example`).toMatch(pattern);
      expect(all, String(pattern)).not.toMatch(pattern);
    }
    for (const word of [
      'ficheiro',
      'ecrã',
      'guardar',
      'tipo de letra',
      'definições',
      'utilizador',
      'eliminar',
      'etiqueta',
      'carácter',
    ])
      expect(all.toLowerCase(), word).toContain(word);
    // "tu" in the 2nd person: its verbs and possessives.
    expect(all).toMatch(whole('podes|queres|tens'));
    expect(all).toMatch(whole('teu|tua|teus|tuas'));
    // "a" + infinitive for an action under way: "A carregar…", "A analisar…".
    expect(all).toMatch(whole('a \\p{L}+(ar|er|ir)…'));
    // The spelling of Portugal (AO 1990): ativar, ação, atual — but facto, contacto, equipa.
    expect(all.toLowerCase()).toContain('ativar');
    expect(all).not.toMatch(whole('activ\\p{L}*|acção|acções|direcção|selecção|actua\\p{L}*'));
  });

  it('says the glossary words (tipo de letra, estilo, duplicado, fundição, etiqueta …), not the English ones', () => {
    // "kerning", "tracking", "tofu" are the glossary's pt-pt (†); one face of a family is an
    // "estilo", never "face".
    for (const english of [
      /\bfonts?\b/i,
      /\bfaces?\b/i,
      /\bweights?\b/i,
      /\bwidths?\b/i,
      /\bduplicates?\b/i,
      /\bfolders?\b/i,
      /\blibrary\b/i,
      /\bcollections?\b/i,
      /\bglyphs?\b/i,
      /\bfoundr(y|ies)\b/i,
      /\blicen[cs]es?\b/i,
      /\bline height\b/i,
      /\bwaterfall\b/i,
      /\bfamil(y|ies)\b/i,
      /\bstyles?\b/i,
      /\btypefaces?\b/i,
      /\bcharacters?\b/i,
      /\bligatures?\b/i,
      /\b(axis|axes)\b/i,
      /\bpangrams?\b/i,
      /\bcatalogs?\b/i,
      /\b(de)?activat(e|es|ed|ing|ion)\b/i,
      /\bkeepers?\b/i,
      /\bspecimens?\b/i,
      /\bsets?\b/i,
      /\bfiles?\b/i,
      /\bsettings\b/i,
      // Spain's words for the glossary's terms.
      /\bfuentes?\b/i,
      /\bcarpetas?\b/i,
    ])
      expect(all, String(english)).not.toMatch(english);
    for (const word of [
      'tipo de letra',
      'família',
      'estilo',
      'peso',
      'largura',
      'ativar',
      'desativar',
      'coleção',
      'coleção rápida',
      'etiqueta',
      'conjunto',
      'glifo',
      'carácter',
      'ligadura',
      'entrelinha',
      'eixo',
      'cascata',
      'espécime',
      'pangrama',
      'fundição',
      'licença',
      'duplicado',
      'cópia mantida',
      'biblioteca',
      'pasta',
      'catálogo',
    ])
      expect(all.toLowerCase(), word).toContain(word);
  });

  it('is its own catalog: its sentences are not the Brazilian ones', () => {
    // Short labels the two share ("Fechar", "Cancelar", "Família", "{done} de {total}") and
    // plain sentences with no word that differs are the same in both; the rest is written in
    // the Portuguese of Portugal. E59.15 counted 1,204 of 2,742 messages the same in all, but
    // only 54 of the 636 with eight words or more: a copy of the Brazilian catalog with a few
    // words swapped would keep most of its long sentences.
    const br = new Map(texts(CATALOGS['pt-br']!));
    const same = (list: [string, string][]) => list.filter(([key, text]) => br.get(key) === text);
    expect(same(ptTexts).length / ptTexts.length).toBeLessThan(0.5);
    const sentences = ptTexts.filter(([, text]) => text.split(/\s+/).length >= 8);
    expect(same(sentences).length / sentences.length).toBeLessThan(0.15);
  });

  it('counts 1 as one, a whole million as many, the rest (0 too) as other', () => {
    setLocale('pt-pt');
    const nbsp = String.fromCharCode(0xa0);
    expect(t('sources.fonts', { count: 0 })).toBe('0 tipos de letra');
    expect(t('sources.fonts', { count: 1 })).toBe('1 tipo de letra');
    expect(t('sources.fonts', { count: 2 })).toBe('2 tipos de letra');
    expect(t('sources.fonts', { count: 1_000_000 })).toBe(
      `1${nbsp}000${nbsp}000 de tipos de letra`,
    );
    // Where English gives a zero form, Portuguese gives one too, and it wins for 0.
    expect(t('shell.tray.active', { count: 0 })).toBe('Nenhum tipo de letra ativo');
    expect(t('shell.tray.active', { count: 1 })).toBe('1 tipo de letra ativo');
    expect(t('shell.tray.active', { count: 3 })).toBe('3 tipos de letra ativos');
  });
});

describe('Serbian (Latin) (E59.10)', () => {
  const srTexts = texts(CATALOGS['sr-latn']!);
  afterEach(() => setLocale('en'));
  // Names stay English (the glossary's "Never translated"): the app, services, licenses, code in
  // backticks, the CLI and the MCP argument names an error message quotes.
  const names =
    /\{\w+\}|Font Fu|Font Switch|Adobe Fonts|Google Fonts|fonts\.adobe\.com|\w+ Font Licen[cs]e|Apache License|`[^`]*`|fm duplicates|source_id ili folder|source_id, folder|source_id|\w+_folder/g;
  const all = srTexts.map(([, text]) => text.replace(names, '')).join('\n');
  // A whole word, also when it ends in a letter with a mark ("izbriši"): `\b` without the u flag
  // sees no boundary after "š".
  const whole = (source: string) =>
    new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${source})(?![\p{L}\p{N}_])`, 'iu');

  it('names itself Srpski (latinica)', () => {
    expect(CATALOGS['sr-latn']!.meta).toEqual({ name: 'Srpski (latinica)' });
  });

  it('writes quotes with „ “, never straight quotes, and no !', () => {
    expect(srTexts.filter(([, text]) => /['"]/.test(text))).toEqual([]);
    expect(srTexts.filter(([, text]) => text.includes('!'))).toEqual([]);
    expect(srTexts.some(([, text]) => text.includes('„'))).toBe(true);
  });

  it('is Latin script with č ć đ š ž written as letters, never Cyrillic or the marks dropped', () => {
    expect(srTexts.filter(([, text]) => /[Ѐ-ӿ]/u.test(text))).toEqual([]);
    for (const letter of ['č', 'ć', 'đ', 'š', 'ž']) expect(all, letter).toContain(letter);
    // Common words with their marks dropped, as a keyboard without them would type them.
    for (const ascii of [
      'sacuvaj',
      'podesavanja',
      'stampaj',
      'sirina',
      'obrisi',
      'izadi',
      'vise',
      'sta',
      'ce',
    ])
      expect(all, ascii).not.toMatch(whole(ascii));
  });

  it('is ekavian and Serbian: never the ijekavian forms or the words of Croatian', () => {
    // Each word, with a sentence it must catch.
    const foreign: [RegExp, string][] = [
      [whole(String.raw`primjer\p{L}*`), 'Na primjer'],
      [whole(String.raw`mjest\p{L}*`), 'Na mjestu'],
      [whole(String.raw`mjesec\p{L}*`), 'Prošlog mjeseca'],
      [whole(String.raw`vrijem\p{L}*`), 'Vrijeme'],
      [whole('prije'), 'Prije skeniranja'],
      [whole('uvijek'), 'Uvijek'],
      [whole(String.raw`dio|dijel\p{L}*`), 'Dio fonta'],
      [whole(String.raw`cijel\p{L}*`), 'Cijela biblioteka'],
      [whole(String.raw`promijen\p{L}*|zamijen\p{L}*`), 'Promijeni'],
      [whole(String.raw`rješ\p{L}*`), 'Rješenje'],
      [whole(String.raw`datotek\p{L}*`), 'Datoteka'],
      [whole(String.raw`spremi|spremljen\p{L}*`), 'Spremi'],
      [whole(String.raw`postavk\p{L}*`), 'Postavke'],
      [whole(String.raw`zaslon\p{L}*`), 'Zaslon'],
      [whole(String.raw`popis\p{L}*`), 'Popis fontova'],
      [whole(String.raw`sustav\p{L}*`), 'Sustav'],
      [whole(String.raw`knjižnic\p{L}*`), 'Knjižnica'],
      [whole(String.raw`zbirk\p{L}*`), 'Zbirka'],
      [whole('izbriši'), 'Izbriši'],
      [whole('ispiši'), 'Ispiši'],
      [whole(String.raw`skupin\p{L}*`), 'Skupina duplikata'],
      [whole(String.raw`ljevaonic\p{L}*`), 'Ljevaonica'],
      // Formal "Vi"; the glossary's tone is the informal "ti".
      [whole(String.raw`vaš\p{L}*|vam`), 'Vaši fontovi'],
      [whole('izaberite|kliknite|pokušajte|dodajte|možete|želite|imate'), 'Izaberite font'],
    ];
    for (const [pattern, sample] of foreign) {
      expect(sample, `${pattern} catches its own example`).toMatch(pattern);
      expect(all, String(pattern)).not.toMatch(pattern);
    }
  });

  it('says the glossary words (font, stil, debljina, duplikat, fascikla, livnica …), not the English ones', () => {
    // "font", "set", "kerning", "tracking", "tofu" are the glossary's sr-latn (†); one face of a
    // family is a "stil", never "face".
    for (const english of [
      /\bfaces?\b/i,
      /\bweights?\b/i,
      /\bwidths?\b/i,
      /\bduplicates?\b/i,
      /\bfolders?\b/i,
      /\blibrary\b/i,
      /\bcollections?\b/i,
      /\bglyphs?\b/i,
      /\bfoundr(y|ies)\b/i,
      // Serbian "licence", "ligature" and "pangrami" are its own forms of licenca, ligatura,
      // pangram; the English that is not Serbian is "license", "ligatures", "pangrams".
      /\blicenses?\b/i,
      /\bline height\b/i,
      /\bwaterfall\b/i,
      /\bfamil(y|ies)\b/i,
      /\bstyles?\b/i,
      /\btypefaces?\b/i,
      /\bcharacters?\b/i,
      /\bligatures\b/i,
      /\b(axis|axes)\b/i,
      /\bpangrams\b/i,
      /\bcatalogs?\b/i,
      /\b(de)?activat(e|es|ed|ing|ion)\b/i,
      /\bkeepers?\b/i,
      /\bspecimens?\b/i,
      /\btags?\b/i,
      /\bfiles?\b/i,
      /\bsettings\b/i,
      // The glossary's pametna kolekcija, varijabilni font and stilski set: only "font" and
      // "set" stay English.
      /\bsmart\b/i,
      /\bvariable\b/i,
      /\bstylistic\b/i,
    ])
      expect(all, String(english)).not.toMatch(english);
    for (const word of [
      'font',
      'porodic',
      'stil',
      'debljin',
      'širin',
      'aktivira',
      'deaktivira',
      'kolekcij',
      'pametn',
      'brza kolekcija',
      'oznak',
      'set',
      'grup',
      'glif',
      'znak',
      'ligatur',
      'kerning',
      'prored',
      'varijabilni font',
      'osa',
      'kaskad',
      'uzor',
      'pangram',
      'livnic',
      'licenc',
      'duplikat',
      'kopija koja ostaje',
      'bibliotek',
      'fascikl',
      'katalog',
      'fajl',
      'podešavanja',
      'korpa za otpatke',
    ])
      expect(all.toLowerCase(), word).toContain(word);
  });

  it('counts 1, 21 … as one, 2–4, 22–24 … as few, the rest (11–14 too) as other', () => {
    setLocale('sr-latn');
    expect(t('sources.fonts', { count: 0 })).toBe('0 fontova');
    expect(t('sources.fonts', { count: 1 })).toBe('1 font');
    expect(t('sources.fonts', { count: 2 })).toBe('2 fonta');
    expect(t('sources.fonts', { count: 5 })).toBe('5 fontova');
    expect(t('sources.fonts', { count: 11 })).toBe('11 fontova');
    expect(t('sources.fonts', { count: 21 })).toBe('21 font');
    expect(t('sources.fonts', { count: 22 })).toBe('22 fonta');
    // The words around the number agree with it; where English gives a zero form, Serbian does too.
    expect(t('shell.tray.active', { count: 0 })).toBe('Nema aktivnih fontova');
    expect(t('shell.tray.active', { count: 1 })).toBe('1 aktivan font');
    expect(t('shell.tray.active', { count: 2 })).toBe('2 aktivna fonta');
    expect(t('shell.tray.active', { count: 5 })).toBe('5 aktivnih fontova');
    expect(t('shell.tray.active', { count: 11 })).toBe('11 aktivnih fontova');
    expect(t('shell.tray.active', { count: 21 })).toBe('21 aktivan font');
    expect(t('shell.tray.active', { count: 22 })).toBe('22 aktivna fonta');
  });

  it('says the number in every form of a counted message, as one also counts 21, 31 …', () => {
    const missing: string[] = [];
    const walk = (sr: Catalog, en: Catalog, prefix: string) => {
      for (const [k, v] of Object.entries(en)) {
        const mine = sr[k];
        if (typeof v === 'string' || mine === undefined || typeof mine === 'string') continue;
        if (!isPlural(v)) {
          walk(mine as Catalog, v as Catalog, `${prefix}${k}.`);
          continue;
        }
        if (!v.other.includes('{count}')) continue;
        for (const form of ['one', 'few', 'other'] as const)
          if (!(mine as PluralForms)[form]?.includes('{count}'))
            missing.push(`${prefix}${k}: ${form}`);
      }
    };
    walk(CATALOGS['sr-latn']!, CATALOGS[FALLBACK_LOCALE]!, '');
    expect(missing).toEqual([]);
  });
});

describe('Croatian (E59.11)', () => {
  const hrTexts = texts(CATALOGS.hr!);
  afterEach(() => setLocale('en'));
  // Names stay English (the glossary's "Never translated"): the app, services, licenses, code in
  // backticks, the CLI and the MCP argument names an error message quotes.
  const names =
    /\{\w+\}|Font Fu|Font Switch|Adobe Fonts|Google Fonts|fonts\.adobe\.com|\w+ Font Licen[cs]e|Apache License|`[^`]*`|fm duplicates|source_id ili folder|source_id, folder|source_id|face_ids|family_id|collection_id|set_ids?|\w+_folder/g;
  const all = hrTexts.map(([, text]) => text.replace(names, '')).join('\n');
  // A whole word, also when it ends in a letter with a mark ("izbriši").
  const whole = (source: string) =>
    new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${source})(?![\p{L}\p{N}_])`, 'iu');

  it('names itself Hrvatski', () => {
    expect(CATALOGS.hr!.meta).toEqual({ name: 'Hrvatski' });
  });

  it('writes quotes with „ “, never straight quotes, and no !', () => {
    expect(hrTexts.filter(([, text]) => /['"]/.test(text))).toEqual([]);
    expect(hrTexts.filter(([, text]) => text.includes('!'))).toEqual([]);
    expect(hrTexts.some(([, text]) => text.includes('„'))).toBe(true);
  });

  it('is Latin script with č ć đ š ž written as letters, never Cyrillic or the marks dropped', () => {
    expect(hrTexts.filter(([, text]) => /[Ѐ-ӿ]/u.test(text))).toEqual([]);
    for (const letter of ['č', 'ć', 'đ', 'š', 'ž']) expect(all, letter).toContain(letter);
    for (const ascii of ['izbrisi', 'ispisi', 'sirina', 'vise', 'sto', 'ce', 'tocka', 'racunalo'])
      expect(all, ascii).not.toMatch(whole(ascii));
  });

  it('is ijekavian and Croatian: never the ekavian forms or the words of Serbian', () => {
    // Each word, with a sentence it must catch.
    const foreign: [RegExp, string][] = [
      [whole(String.raw`primer\p{L}*`), 'Na primer'],
      [whole(String.raw`mest[aouie]|mestim\p{L}*`), 'Na mestu'],
      [whole(String.raw`mesec\p{L}*`), 'Prošlog meseca'],
      [whole(String.raw`vreme\p{L}*|vremen\p{L}*`), 'Vreme'],
      [whole('pre|uvek|ovde|gde|dole|levo'), 'Pre skeniranja'],
      [whole(String.raw`deo|ceo|cel[aeiou]\p{L}*`), 'Ceo font'],
      [whole(String.raw`promen\p{L}*|zamen\p{L}*`), 'Promeni'],
      [whole(String.raw`rešen\p{L}*|sledeć\p{L}*|uspešn\p{L}*`), 'Sledeći korak'],
      [whole(String.raw`svetl\p{L}*|bel[aeiou]`), 'Svetla tema'],
      [whole(String.raw`fajl\p{L}*`), 'Fajl'],
      [whole(String.raw`fascikl\p{L}*`), 'Fascikla'],
      [whole(String.raw`sačuvaj|štampa\p{L}*`), 'Sačuvaj'],
      [whole(String.raw`podešavanj\p{L}*`), 'Podešavanja'],
      [whole(String.raw`ekran\p{L}*`), 'Ekran'],
      [whole('lista|liste|listu|listi'), 'Lista fontova'],
      [whole(String.raw`sistem\p{L}*`), 'Sistem'],
      [whole(String.raw`bibliotek\p{L}*`), 'Biblioteka'],
      [whole(String.raw`kolekcij\p{L}*`), 'Kolekcija'],
      [whole(String.raw`obriši|korp\p{L}*`), 'Obriši'],
      [whole(String.raw`livnic\p{L}*`), 'Livnica'],
      [whole('osa|ose|osu|osom'), 'Osa debljine'],
      [whole('šta|ko'), 'Šta je ovo'],
      [whole(String.raw`hiljad\p{L}*|tačk\p{L}*|tastatur\p{L}*|računar\p{L}*`), 'Tastatura'],
      [whole(String.raw`dugm\p{L}*|interfejs\p{L}*|podrazumevan\p{L}*`), 'Podrazumevano'],
      [whole(String.raw`obaveštenj\p{L}*|uslov\p{L}*|takođe|tokom|ponovo`), 'Pokušaj ponovo'],
      [whole(String.raw`grešk\p{L}*|greška`), 'Kôd greške'],
      [whole(String.raw`istorij\p{L}*|bezbedn\p{L}*|dozvol\p{L}*`), 'Istorija'],
      // Formal "Vi"; the glossary's tone is the informal "ti".
      [whole(String.raw`vaš\p{L}*|vam`), 'Vaši fontovi'],
      [whole('odaberite|kliknite|pokušajte|dodajte|možete|želite|imate'), 'Odaberite font'],
    ];
    for (const [pattern, sample] of foreign) {
      expect(sample, `${pattern} catches its own example`).toMatch(pattern);
      expect(all, String(pattern)).not.toMatch(pattern);
    }
  });

  it('says the infinitive, never "da" with the present', () => {
    const daPresent = whole(
      String.raw`da li|(?:mo(?:že|žeš|žemo|gu|glo|gao|gla|gle|gli)|mora\p{L}*|treba\p{L}*|želi\p{L}*|pokušaj\p{L}*|uspe\p{L}*|počn\p{L}*|prestan\p{L}*) da`,
    );
    for (const sample of ['Da li želiš', 'Možeš da dodaš', 'Nije moglo da se pročita'])
      expect(sample).toMatch(daPresent);
    expect(hrTexts.filter(([, text]) => daPresent.test(text))).toEqual([]);
  });

  it("says the glossary words (datoteka, mapa, spremi, ispis, popis, sustav …), not Serbian's or English", () => {
    // "font", "set", "kerning", "tracking", "tofu" are the glossary's hr (†).
    for (const english of [
      /\bfaces?\b/i,
      /\bweights?\b/i,
      /\bwidths?\b/i,
      /\bduplicates?\b/i,
      /\bfolders?\b/i,
      /\blibrary\b/i,
      /\bcollections?\b/i,
      /\bglyphs?\b/i,
      /\bfoundr(y|ies)\b/i,
      /\blicenses?\b/i,
      /\bline height\b/i,
      /\bwaterfall\b/i,
      /\bfamil(y|ies)\b/i,
      /\bstyles?\b/i,
      /\btypefaces?\b/i,
      /\bcharacters?\b/i,
      /\bligatures\b/i,
      /\b(axis|axes)\b/i,
      /\bpangrams\b/i,
      /\bcatalogs?\b/i,
      /\b(de)?activat(e|es|ed|ing|ion)\b/i,
      /\bkeepers?\b/i,
      /\bspecimens?\b/i,
      /\btags?\b/i,
      /\bfiles?\b/i,
      /\bsettings\b/i,
      /\bsmart\b/i,
      /\bvariable\b/i,
      /\bstylistic\b/i,
    ])
      expect(all, String(english)).not.toMatch(english);
    for (const word of [
      'font',
      'obitelj',
      'stil',
      'debljin',
      'širin',
      'aktivira',
      'deaktivira',
      'zbirk',
      'pametn',
      'brza zbirka',
      'oznak',
      'set',
      'skupin',
      'glif',
      'znak',
      'ligatur',
      'kerning',
      'prored',
      'varijabilni font',
      'kaskad',
      'uzor',
      'pangram',
      'ljevaonic',
      'licencij',
      'duplikat',
      'kopija koja ostaje',
      'knjižnic',
      'mapa',
      'katalog',
      'datotek',
      'spremi',
      'ispis',
      'popis',
      'sustav',
      'zaslon',
      'postavke',
      'izbriši',
      'koš za smeće',
      'primjer',
    ])
      expect(all.toLowerCase(), word).toContain(word);
    expect(all).toMatch(whole('os|osi|osima'));
  });

  it('is ijekavian where the two languages part (mjesto, vrijeme, prije, uvijek, cijeli …)', () => {
    for (const word of [
      'mjest',
      'vrijem',
      'prije',
      'uvijek',
      'cijel',
      'promijen',
      'sljedeć',
      'ovdje',
    ])
      expect(all.toLowerCase(), word).toContain(word);
  });

  it('names the months in Croatian, as Intl writes them for a date', () => {
    setLocale('hr');
    const months = Array.from({ length: 12 }, (_, m) =>
      formatDate(Date.UTC(2026, m, 15, 12), { month: 'long', timeZone: 'UTC' }),
    );
    expect(months).toEqual([
      'siječanj',
      'veljača',
      'ožujak',
      'travanj',
      'svibanj',
      'lipanj',
      'srpanj',
      'kolovoz',
      'rujan',
      'listopad',
      'studeni',
      'prosinac',
    ]);
    expect(formatDate(Date.UTC(2026, 9, 21, 12), { dateStyle: 'long', timeZone: 'UTC' })).toBe(
      '21. listopada 2026.',
    );
  });

  it('is its own catalog: most of its messages are not the Serbian ones', () => {
    // Short words the two languages share ("Zatvori", "{count} fonta") are the same in both;
    // the rest is written in Croatian. E59.11 counted 1,012 of 2,740 the same (108 of them as
    // in English too); a copy of the Serbian catalog would be far above half.
    const sr = new Map(texts(CATALOGS['sr-latn']!));
    const same = hrTexts.filter(([key, text]) => sr.get(key) === text);
    expect(same.length / hrTexts.length).toBeLessThan(0.4);
  });

  it('counts 1, 21 … as one, 2–4, 22–24 … as few, the rest (11–14 too) as other', () => {
    setLocale('hr');
    expect(t('sources.fonts', { count: 0 })).toBe('0 fontova');
    expect(t('sources.fonts', { count: 1 })).toBe('1 font');
    expect(t('sources.fonts', { count: 2 })).toBe('2 fonta');
    expect(t('sources.fonts', { count: 5 })).toBe('5 fontova');
    expect(t('sources.fonts', { count: 11 })).toBe('11 fontova');
    expect(t('sources.fonts', { count: 21 })).toBe('21 font');
    expect(t('sources.fonts', { count: 22 })).toBe('22 fonta');
    // The words around the number agree with it; where English gives a zero form, Croatian does too.
    expect(t('shell.tray.active', { count: 0 })).toBe('Nema aktivnih fontova');
    expect(t('shell.tray.active', { count: 1 })).toBe('1 aktivan font');
    expect(t('shell.tray.active', { count: 2 })).toBe('2 aktivna fonta');
    expect(t('shell.tray.active', { count: 5 })).toBe('5 aktivnih fontova');
    expect(t('shell.tray.active', { count: 11 })).toBe('11 aktivnih fontova');
    expect(t('shell.tray.active', { count: 21 })).toBe('21 aktivan font');
    expect(t('shell.tray.active', { count: 22 })).toBe('22 aktivna fonta');
  });

  it('keeps a counted phrase another message inserts out of agreement with its verb or case', () => {
    // stores/quickCollection.ts and DuplicatesPlan.vue insert "1 font" / "2 fonta" / "1 datoteka"
    // (nominative) into a sentence. "{fonts} dodano" would read "1 font dodano"; "sakrij {hidden}"
    // would read "sakrij 1 datoteka" (the object needs "datoteku"). After a colon the phrase reads
    // right for every count.
    setLocale('hr');
    for (const count of [1, 2, 5, 11, 21, 22]) {
      const fonts = t('quickCollection.fonts', { count });
      const files = t('duplicatesModule.history.files', { count });
      expect(t('quickCollection.added', { fonts, total: fonts })).toBe(
        `U Brzu zbirku dodano: ${fonts} (${fonts}).`,
      );
      expect(t('quickCollection.removed', { fonts, total: fonts })).toBe(
        `Iz Brze zbirke uklonjeno: ${fonts} (${fonts}).`,
      );
      expect(t('quickCollection.saved', { fonts, name: 'Naslovi' })).toBe(
        `Spremljeno kao zbirka „Naslovi“: ${fonts}.`,
      );
      expect(t('quickCollection.tagged', { fonts, name: 'Naslovi' })).toBe(
        `Označeno s „Naslovi“: ${fonts}.`,
      );
      expect(t('duplicatesModule.plan.applyHide', { hidden: files })).toBe(`Sakrij: ${files}`);
      expect(
        t('duplicatesModule.plan.applyBoth', { trashed: files, hidden: files, trash: 'Smeće' }),
      ).toBe(`Premjesti u Smeće: ${files} · sakrij: ${files}`);
    }
    expect(t('quickCollection.fonts', { count: 21 })).toBe('21 font');
    expect(t('duplicatesModule.history.files', { count: 1 })).toBe('1 datoteka');
  });

  it('says the number in every form of a counted message, as one also counts 21, 31 …', () => {
    const missing: string[] = [];
    const walk = (hr: Catalog, en: Catalog, prefix: string) => {
      for (const [k, v] of Object.entries(en)) {
        const mine = hr[k];
        if (typeof v === 'string' || mine === undefined || typeof mine === 'string') continue;
        if (!isPlural(v)) {
          walk(mine as Catalog, v as Catalog, `${prefix}${k}.`);
          continue;
        }
        if (!v.other.includes('{count}')) continue;
        for (const form of ['one', 'few', 'other'] as const)
          if (!(mine as PluralForms)[form]?.includes('{count}'))
            missing.push(`${prefix}${k}: ${form}`);
      }
    };
    walk(CATALOGS.hr!, CATALOGS[FALLBACK_LOCALE]!, '');
    expect(missing).toEqual([]);
  });
});

describe('t', () => {
  it('reads a message in the locale, fills placeholders and falls back to English', () => {
    expect(t('common.close')).toBe('Close');
    setLocale('de');
    expect(t('common.close')).toBe('Schließen');
    expect(t('app.helpAction', { page: 'Quellen' })).toBe('Hilfe: Quellen');
    expect(t('no.such.key' as MessageKey)).toBe('no.such.key');
  });

  it('uses the plural rules of the locale and formats counts with Intl', () => {
    expect(t('shell.tray.active', { count: 0 })).toBe('No fonts active');
    expect(t('shell.tray.active', { count: 1 })).toBe('1 font active');
    expect(t('shell.tray.active', { count: 1234 })).toBe('1,234 fonts active');
    setLocale('de');
    expect(t('shell.tray.active', { count: 1 })).toBe('1 Schrift aktiv');
    expect(t('shell.tray.active', { count: 1234 })).toBe('1.234 Schriften aktiv');
  });

  it('formats numbers and dates for the locale', () => {
    const day = Date.UTC(2026, 9, 21, 12);
    expect(formatNumber(1234.5)).toBe('1,234.5');
    const en = formatDate(day, { dateStyle: 'long', timeZone: 'UTC' });
    setLocale('de');
    expect(formatNumber(1234.5)).toBe('1.234,5');
    expect(formatDate(day, { dateStyle: 'long', timeZone: 'UTC' })).toBe('21. Oktober 2026');
    expect(en).toBe('October 21, 2026');
  });

  it('follows setLocale inside a computed, without a restart', () => {
    const label = computed(() => t('app.openSettings'));
    expect(label.value).toBe('Open settings');
    setLocale('de');
    expect(label.value).toBe('Einstellungen öffnen');
    expect(locale()).toBe('de');
    setLocale('xx');
    expect(locale()).toBe('en');
  });
});

describe('resolveLocale', () => {
  it('follows the OS for System and falls back to English', () => {
    expect(resolveLocale('system', ['de-AT', 'en-US'])).toBe('de');
    expect(resolveLocale(undefined, ['ja-JP', 'de'])).toBe('de');
    expect(resolveLocale('system', ['ja-JP', 'ko'])).toBe('en');
    expect(resolveLocale('system', [])).toBe('en');
  });

  it('takes an explicit choice over the OS', () => {
    expect(resolveLocale('en', ['de-DE'])).toBe('en');
    expect(resolveLocale('de', ['en-US'])).toBe('de');
  });

  it('finds Spanish for a Spanish system, from Spain or Latin America (E59.6)', () => {
    for (const os of ['es', 'es-ES', 'es-MX', 'es-419', 'es-AR'])
      expect(resolveLocale('system', [os, 'en-US']), os).toBe('es');
    expect(resolveLocale('es', ['de-DE'])).toBe('es');
  });

  it('finds French for a French system, from France, Canada, Belgium or Switzerland (E59.7)', () => {
    for (const os of ['fr', 'fr-FR', 'fr-CA', 'fr-BE', 'fr-CH'])
      expect(resolveLocale('system', [os, 'en-US']), os).toBe('fr');
    expect(resolveLocale('fr', ['de-DE'])).toBe('fr');
  });

  it('finds Italian for an Italian system, from Italy or Switzerland (E59.8)', () => {
    for (const os of ['it', 'it-IT', 'it-CH', 'it-SM'])
      expect(resolveLocale('system', [os, 'en-US']), os).toBe('it');
    expect(resolveLocale('it', ['de-DE'])).toBe('it');
  });

  it('finds Brazilian Portuguese for a system set to pt-BR or to Portuguese with no region (E59.9)', () => {
    for (const os of ['pt', 'pt-BR', 'pt_BR', 'PT-br'])
      expect(resolveLocale('system', [os, 'en-US']), os).toBe('pt-br');
    expect(resolveLocale('pt-br', ['de-DE'])).toBe('pt-br');
  });

  it('finds European Portuguese for a system set to pt-PT or to another region of Portuguese but Brazil (E59.15)', () => {
    for (const os of ['pt-PT', 'pt_PT', 'PT-pt', 'pt-AO', 'pt-MZ', 'pt-CV', 'pt-GW', 'pt-TL'])
      expect(resolveLocale('system', [os, 'en-US']), os).toBe('pt-pt');
    expect(resolveLocale('pt-pt', ['pt-BR'])).toBe('pt-pt');
    // Portuguese with no region, or Brazil's, stays Brazilian.
    expect(resolveLocale('system', ['pt', 'en-US'])).toBe('pt-br');
    expect(resolveLocale('system', ['pt-BR', 'en-US'])).toBe('pt-br');
  });

  it('finds Serbian (Latin) for a Serbian system in either script or with none named (E59.10)', () => {
    for (const os of [
      'sr',
      'sr-RS',
      'sr-Latn',
      'sr-Latn-RS',
      'sr-Cyrl',
      'sr-Cyrl-RS',
      'sr_Cyrl_ME',
    ])
      expect(resolveLocale('system', [os, 'en-US']), os).toBe('sr-latn');
    expect(resolveLocale('sr-latn', ['de-DE'])).toBe('sr-latn');
  });

  it('finds Croatian for a Croatian system, from Croatia or Bosnia and Herzegovina (E59.11)', () => {
    for (const os of ['hr', 'hr-HR', 'hr_HR', 'HR-hr', 'hr-BA'])
      expect(resolveLocale('system', [os, 'en-US']), os).toBe('hr');
    expect(resolveLocale('hr', ['de-DE'])).toBe('hr');
    // Croatian and Serbian are two catalogs: neither stands in for the other.
    expect(resolveLocale('system', ['hr-HR', 'sr-Latn-RS'])).toBe('hr');
    expect(resolveLocale('system', ['sr-Latn-RS', 'hr-HR'])).toBe('sr-latn');
  });

  it('reads a language whose catalog is not there yet as English (E59.1)', () => {
    for (const language of ['es', 'fr', 'hr', 'it', 'pt-br', 'pt-pt', 'sr-latn'] as const) {
      const expected = language in CATALOGS ? language : 'en';
      expect(resolveLocale(language, ['de-DE']), language).toBe(expected);
      expect(LOCALES.includes(language), language).toBe(language in CATALOGS);
    }
  });

  it('matches a system tag with a script or a region through matchLocale', () => {
    const serbian = 'sr-latn' in CATALOGS ? 'sr-latn' : 'de';
    expect(resolveLocale('system', ['sr-Latn-RS', 'de'])).toBe(serbian);
    expect(resolveLocale('system', ['sr-Cyrl-RS', 'de'])).toBe(serbian);
    expect(resolveLocale('system', ['sr', 'de'])).toBe(serbian);
    // Each Portuguese stands in for the other while one catalog is missing.
    const either = (first: string, second: string) =>
      first in CATALOGS ? first : second in CATALOGS ? second : 'de';
    const brazil = either('pt-br', 'pt-pt');
    expect(resolveLocale('system', ['pt', 'de'])).toBe(brazil);
    expect(resolveLocale('system', ['pt-BR', 'de'])).toBe(brazil);
    const portugal = either('pt-pt', 'pt-br');
    expect(resolveLocale('system', ['pt-PT', 'de'])).toBe(portugal);
  });
});

const ERROR_CODES = Object.keys(ERROR_KEYS) as ErrorKey[];
/** The nine general lines, one per kind, for an error without a code of its own. */
const KINDS = [
  'notFound',
  'invalidRequest',
  'conflict',
  'permissionDenied',
  'unsupported',
  'busy',
  'io',
  'cancelled',
  'internal',
];

/** The error `key` as the core sends it: its English sentence filled from `params`. */
function coreError(
  key: ErrorKey,
  params: Record<string, string> = ERROR_KEYS[key].sample,
): ApiError {
  const info = ERROR_KEYS[key];
  return {
    code: info.code,
    message: renderErrorMessage(info.message, params),
    detail: null,
    key,
    params,
  };
}

describe('the errors group (E59.4)', () => {
  const en = flatten(CATALOGS[FALLBACK_LOCALE]);

  it("en.json says every code of the generated list in the core's own sentence", () => {
    const missing = ERROR_CODES.filter((key) => !en.has(`errors.${key}`));
    expect(missing).toEqual([]);
    for (const key of ERROR_CODES) {
      const { sample } = ERROR_KEYS[key];
      const message = en.get(`errors.${key}`)!.text;
      expect(renderErrorMessage(message, sample), key).toBe(
        renderErrorMessage(ERROR_KEYS[key].message, sample),
      );
    }
  });

  it('en.json has no error message but the codes of the list and the nine general lines', () => {
    const known = new Set([...ERROR_CODES, ...KINDS].map((k) => `errors.${k}`));
    const extra = [...en.keys()].filter((k) => k.startsWith('errors.') && !known.has(k));
    expect(extra).toEqual([]);
    for (const kind of KINDS) expect(en.get(`errors.${kind}`)?.text, kind).toBeTruthy();
  });

  it('the comparison holds an error message to the placeholders of English', () => {
    const report = compare({ errors: { folder: { notFound: 'Der Ordner fehlt.' } } });
    expect(report.placeholders).toEqual(['errors.folder.notFound']);
  });
});

describe('errorMessage', () => {
  const keyless = { code: 'notFound' as const, message: 'This face is gone.', detail: null };

  it("shows the core's sentence in English, with the code beside it", () => {
    const e = coreError('folder.notFound', { path: 'D:\\Fonts\\Gone' });
    expect(errorMessage(e)).toBe(e.message);
    expect(errorCode(e)).toBe('folder.notFound');
    expect(errorMessage(keyless)).toBe('This face is gone.');
    expect(errorCode(keyless)).toBeNull();
  });

  it("says the code's message in another locale, with its values as they are", () => {
    setLocale('de');
    const e = coreError('folder.notFound', { path: 'D:\\Fonts\\Gone' });
    expect(errorMessage(e)).toBe('Der Ordner D:\\Fonts\\Gone wurde nicht gefunden.');
    const view = errorParts(e);
    expect(view.parts.filter((p) => p.value).map((p) => p.text)).toEqual(['D:\\Fonts\\Gone']);
    expect(view).toMatchObject({ detail: null, code: 'folder.notFound' });
    expect(errorCode(e)).toBe('folder.notFound');
  });

  it('formats a number for the language, and leaves an id as it is', () => {
    setLocale('de');
    const size = coreError('settings.cacheSizeOutOfRange', { min: '64', max: '10240' });
    expect(errorMessage(size)).toContain('10.240');
    expect(errorMessage(coreError('source.notFound', { id: '12345' }))).toContain('12345');
  });

  it('shows every value that is not an amount as it is: a code point, a face, a name', () => {
    for (const tag of ['en', 'de']) {
      setLocale(tag);
      expect(errorMessage(coreError('character.notFound', { codePoint: '0416' })), tag).toMatch(
        /U\+0416\b/,
      );
      const glyph = coreError('glyph.notFound', { glyph: 'a', codePoint: '2014', face: '12345' });
      expect(errorMessage(glyph), tag).toMatch(/U\+2014\b/);
      expect(errorMessage(glyph), tag).toContain('12345');
      const taken = errorParts(coreError('collection.nameTaken', { name: '2024' }));
      expect(
        taken.parts.filter((p) => p.value).map((p) => p.text),
        tag,
      ).toEqual(['2024']);
    }
  });

  it("in English says every code with its sample exactly as the core's sentence", () => {
    setLocale('en');
    for (const key of ERROR_CODES) {
      const e = coreError(key);
      // An amount is formatted for the language (10240 → 10,240); nothing else changes.
      const amounts = Object.fromEntries(
        Object.entries(ERROR_KEYS[key].sample).map(([n, v]) => [
          n,
          ['min', 'max', 'count', 'value'].includes(n) && /^\d+$/.test(v)
            ? Number(v).toLocaleString('en')
            : v,
        ]),
      );
      expect(errorMessage(e), key).toBe(renderErrorMessage(ERROR_KEYS[key].message, amounts));
    }
  });

  it("an error without a code shows the general line of its kind and the core's sentence", () => {
    setLocale('de');
    expect(errorParts(keyless)).toEqual({
      parts: [{ text: 'Das Gesuchte wurde nicht gefunden.', value: false }],
      detail: 'This face is gone.',
      code: null,
    });
    expect(errorMessage(keyless)).toBe('Das Gesuchte wurde nicht gefunden. This face is gone.');
    expect(errorMessage({ ...keyless, code: 'busy' })).toMatch(/andere Aufgabe/);
  });

  it("a code the catalog does not know (a newer core) keeps the code and the core's sentence", () => {
    setLocale('de');
    const newer = {
      code: 'conflict' as const,
      message: 'The thing is new.',
      key: 'thing.fromTheFuture',
      params: {},
    };
    expect(errorParts(newer)).toEqual({
      parts: [{ text: t('errors.conflict'), value: false }],
      detail: 'The thing is new.',
      code: 'thing.fromTheFuture',
    });
    setLocale('en');
    expect(errorMessage(newer)).toBe('The thing is new.');
  });

  it('a value the error lacks falls back to the general line, not a hole', () => {
    setLocale('de');
    const e = { ...coreError('folder.notFound'), params: {} };
    expect(errorParts(e).parts[0]!.text).toBe(t('errors.notFound'));
    expect(errorParts(e).detail).toBe(e.message);
  });

  it('anything that is not an ApiError shows the general internal line in another locale', () => {
    setLocale('de');
    expect(errorMessage({ code: 'fromTheFuture', message: 'New problem.' })).toBe(
      `${t('errors.internal')} New problem.`,
    );
    expect(errorMessage(new Error('boom'))).toBe(`${t('errors.internal')} boom`);
    expect(errorMessage(undefined)).toBe(t('errors.internal'));
  });

  it('every code is said in every language without a placeholder left', () => {
    for (const tag of Object.keys(CATALOGS)) {
      setLocale(tag as Parameters<typeof setLocale>[0]);
      for (const key of ERROR_CODES) {
        const text = errorMessage(coreError(key));
        expect(text, `${tag}: ${key}`).not.toMatch(/[{}]/);
      }
    }
  });
});

describe("the Compare button's title (E48.8)", () => {
  afterEach(() => setLocale('system'));

  it('says that the chord starts a new comparison, in every locale, and never "pins"', () => {
    const newComparison: Record<string, RegExp> = {
      en: /starts a new comparison with the selected font/,
      de: /beginnt einen neuen Vergleich mit der ausgewählten Schrift/,
      es: /inicia una nueva comparación con la fuente seleccionada/,
      fr: /lance une nouvelle comparaison avec la police sélectionnée/,
      it: /avvia un nuovo confronto con il font selezionato/,
      'pt-br': /inicia uma nova comparação com a fonte selecionada/,
      'pt-pt': /inicia uma nova comparação com o tipo de letra selecionado/,
      'sr-latn': /započinje novo poređenje sa izabranim fontom/,
      hr: /započinje novu usporedbu s odabranim fontom/,
    };
    for (const tag of Object.keys(CATALOGS)) {
      setLocale(tag as Parameters<typeof setLocale>[0]);
      const title = t('home.compareTitle', { chord: 'C' });
      expect(title, tag).not.toMatch(
        /\bpin|anheft|heftet|\bfija|\bancla|épingl|\bfiss|appunt|\bfixa|alfinet|zakač|prikač/i,
      );
      expect(newComparison[tag], `${tag}: a check for this locale`).toBeDefined();
      expect(title, tag).toMatch(newComparison[tag]!);
      expect(title, tag).toContain('C');
    }
  });
});
