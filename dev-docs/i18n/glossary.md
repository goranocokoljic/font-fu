# Glossary of type terms

One word per term, per language, for every catalog in
`apps/desktop/src/locales/`. A translator (person or agent) uses the word in
this table every time the term comes up, in every string. A term that is not
here is translated as the language says it best; add it here when it comes up
again and again.

Languages: `de` German, `es` Spanish, `fr` French, `it` Italian, `pt-br`
Portuguese (Brazil), `pt-pt` Portuguese (Portugal), `sr-latn` Serbian (Latin
script, ekavian), `hr` Croatian.

The German column is what `de.json` says today. It is not changed here. Where
German says one term in two or more ways, the term is listed under
[German: to settle in E59.4](#german-to-settle-in-e594).

## Type terms

A cell marked † keeps the English word (or a form of it), because designers
who speak that language say it so. The note under the table says why.

| English | de | es | fr | it | pt-br | pt-pt | sr-latn | hr |
|---|---|---|---|---|---|---|---|---|
| font | Schrift | fuente | police | font † | fonte | tipo de letra | font † | font † |
| family | Familie | familia | famille | famiglia | família | família | porodica | obitelj |
| style (one face of a family) | Schnitt | estilo | style | stile | estilo | estilo | stil | stil |
| typeface | Schrift | tipo de letra | caractère | carattere | tipo | tipo de letra | pismo | pismo |
| weight | Stärke | peso | graisse | peso | peso | peso | debljina | debljina |
| width | Breite | anchura | chasse | larghezza | largura | largura | širina | širina |
| activate | aktivieren | activar | activer | attivare | ativar | ativar | aktivirati | aktivirati |
| deactivate | deaktivieren | desactivar | désactiver | disattivare | desativar | desativar | deaktivirati | deaktivirati |
| collection | Sammlung | colección | collection | raccolta | coleção | coleção | kolekcija | zbirka |
| smart collection | intelligente Sammlung | colección inteligente | collection intelligente | raccolta smart † | coleção inteligente | coleção inteligente | pametna kolekcija | pametna zbirka |
| Quick Collection | Schnellsammlung | Colección rápida | Collection rapide | Raccolta rapida | Coleção rápida | Coleção rápida | Brza kolekcija | Brza zbirka |
| tag (noun) | Tag † | etiqueta | étiquette | tag † | tag † | etiqueta | oznaka | oznaka |
| tag (verb) | taggen † | etiquetar | étiqueter | taggare † | adicionar tag | etiquetar | označiti | označiti |
| set (of fonts to activate) | Set † | conjunto | ensemble | set † | conjunto | conjunto | set † | set † |
| set (of duplicates) | Satz | grupo | groupe | gruppo | grupo | grupo | grupa | skupina |
| stylistic set | stilistischer Satz | conjunto estilístico | jeu stylistique | set stilistico | conjunto estilístico | conjunto estilístico | stilski set | stilski set |
| glyph | Glyphe | glifo | glyphe | glifo | glifo | glifo | glif | glif |
| character | Zeichen | carácter | caractère | carattere | caractere | carácter | znak | znak |
| ligature | Ligatur | ligadura | ligature | legatura | ligadura | ligadura | ligatura | ligatura |
| kerning | Unterschneidung | kerning † | crénage | kerning † | kerning † | kerning † | kerning † | kerning † |
| tracking | Laufweite | tracking † | approche | tracking † | tracking † | tracking † | tracking † | tracking † |
| line height | Zeilenabstand | interlineado | interligne | interlinea | entrelinha | entrelinha | prored | prored |
| variable font | variable Schrift | fuente variable | police variable | font variabile † | fonte variável | tipo de letra variável | varijabilni font † | varijabilni font † |
| axis | Achse | eje | axe | asse | eixo | eixo | osa | os |
| waterfall | Wasserfall | cascada | cascade | cascata | cascata | cascata | kaskada | kaskada |
| specimen | Schriftmuster | muestra | spécimen | specimen † | espécime | espécime | uzorak | uzorak |
| pangram | Pangramm | pangrama | pangramme | pangramma | pangrama | pangrama | pangram | pangram |
| foundry | Schriftgießerei | fundición | fonderie | fonderia | fundidora | fundição | livnica | ljevaonica |
| license | Lizenz | licencia | licence | licenza | licença | licença | licenca | licencija |
| duplicate (noun) | Duplikat | duplicado | doublon | duplicato | duplicata | duplicado | duplikat | duplikat |
| keeper (the copy that stays) | Kopie, die bleibt | copia que se conserva | copie conservée | copia da tenere | cópia mantida | cópia mantida | kopija koja ostaje | kopija koja ostaje |
| library | Bibliothek | biblioteca | bibliothèque | libreria | biblioteca | biblioteca | biblioteka | knjižnica |
| folder | Ordner | carpeta | dossier | cartella | pasta | pasta | fascikla | mapa |
| catalog (online) | Katalog | catálogo | catalogue | catalogo | catálogo | catálogo | katalog | katalog |
| tofu (the empty box of a missing glyph) | Tofu † | tofu † | tofu † | tofu † | tofu † | tofu † | tofu † | tofu † |

Notes on the English words kept (†):

- **font** — Italian, Serbian and Croatian designers say *font* (it: *il font*,
  plural *i font*; sr/hr: *font*, *fonta*, *fontova*). The native words
  (*carattere*, *pismo*) name the typeface as a design, not the file, so they
  are kept for "typeface". Portuguese: see [the two Portuguese](#portuguese-brazil-and-portugal).
- **kerning, tracking** — Spanish, Italian, both Portuguese, Serbian and
  Croatian design tools (InDesign, Illustrator, Figma) show the English word.
  French has its own words in the tools (*crénage*, *approche*); German
  says *Unterschneidung* and *Laufweite*.
- **tag, set** — German, Italian and Brazilian Portuguese designers say *tag*;
  Serbian and Croatian say *set* for a group of fonts to activate (as in
  the font managers they know). A stylistic set is the OpenType term: each
  language uses the name the design tools show.
- **smart collection** — Italian keeps *smart*, as the tools of macOS do in
  Italian (*raccolta smart*).
- **variable font, specimen** — Italian, Serbian and Croatian follow their
  word for *font*. Italian designers say *specimen*.
- **tofu** — the type world's own name for the empty box; every language keeps
  it. In a sentence that a reader must understand at once, say what it is:
  "an empty box (tofu)".

## Tone per language

The same three rules hold for every language:

- **Informal "you"**, as German uses *du*. es *tú*, fr *tu*, it *tu*, pt-br
  *você*, pt-pt *tu*, sr-latn *ti*, hr *ti*.
- **Sentence case.** Only the first word and names get a capital letter, also
  in titles and buttons ("Add folder", never "Add Folder"). German keeps the
  capital of every noun, as its grammar says.
- **No exclamation marks.** Not in toasts, not in empty states.

The form of a button and a menu item:

| Language | Form | Example ("Add folder…") |
|---|---|---|
| de | infinitive, verb last | Ordner hinzufügen… |
| es | infinitive | Añadir carpeta… |
| fr | infinitive | Ajouter un dossier… |
| it | imperative, informal | Aggiungi cartella… |
| pt-br | infinitive | Adicionar pasta… |
| pt-pt | infinitive | Adicionar pasta… |
| sr-latn | imperative, informal | Dodaj fasciklu… |
| hr | imperative, informal | Dodaj mapu… |

So: de, es, fr, pt-br and pt-pt use the infinitive; it, sr-latn and hr use
the imperative of the informal "you" (*aggiungi*, *dodaj*). A sentence that
asks the user to do something (a hint, an empty state) uses the informal
imperative in every language.

## Never translated

Keep these exactly as they are in `en.json`:

- **Font Fu**, the name of the app (and its inflection is avoided: write
  "u aplikaciji Font Fu", not "u Font Fuu").
- **Names of fonts and families** (Inter, Noto Sans), and **names of
  foundries** (Google Fonts, Adobe, Monotype). Also the names of other apps
  and services (Font Switch, Claude Code, InDesign).
- **OpenType feature tags** (`liga`, `kern`, `ss01`) and axis tags (`wght`,
  `wdth`). The readable name of a feature ("Standard ligatures") is translated.
- **File extensions** (`.otf`, `.ttf`, `.woff2`, `.ttc`).
- **Keys of the keyboard** (Ctrl, ⌘, Shift, Alt, Enter, Esc). Write them as
  the keyboard prints them; German keyboards print *Strg*, but the app shows
  Ctrl on every system, so keep Ctrl.
- **Error codes** (`folder.notFound`). The message around them is translated.
- **Placeholders** in braces (`{name}`, `{count}`), units (px, pt, em) and
  the license names (SIL Open Font License).

## Serbian and Croatian

Serbian is written in Latin script, ekavian (*mesec*, *lepo*, *primer* — not
*mjesec*, *lijepo*, *primjer*). Croatian is ijekavian (*mjesec*, *primjer*).
The two catalogs are written each on its own; neither is a copy of the other.

| English | sr-latn | hr |
|---|---|---|
| file | fajl | datoteka |
| folder | fascikla | mapa |
| save | sačuvaj | spremi |
| print | štampaj | ispiši |
| screen | ekran | zaslon |
| list | lista | popis |
| system | sistem | sustav |
| library | biblioteka | knjižnica |
| collection | kolekcija | zbirka |
| settings | podešavanja | postavke |
| delete / trash | obriši / korpa za otpatke | izbriši / koš za smeće |
| example | primer | primjer |
| color | boja | boja |
| foundry | livnica | ljevaonica |
| axis | osa | os |
| set of duplicates | grupa | skupina |

Names of the months (lower case in both, as their grammar says):

| # | sr-latn | hr |
|---|---|---|
| 1 | januar | siječanj |
| 2 | februar | veljača |
| 3 | mart | ožujak |
| 4 | april | travanj |
| 5 | maj | svibanj |
| 6 | jun | lipanj |
| 7 | jul | srpanj |
| 8 | avgust | kolovoz |
| 9 | septembar | rujan |
| 10 | oktobar | listopad |
| 11 | novembar | studeni |
| 12 | decembar | prosinac |

Dates in the app come from `formatDate` (`Intl.DateTimeFormat`), which
writes the months itself; this table is for text that names a month.

## Portuguese: Brazil and Portugal

Two catalogs, `pt-br` and `pt-pt`, each written on its own; neither is a copy
of the other.

| English | pt-br | pt-pt |
|---|---|---|
| font | fonte | tipo de letra |
| you (address) | você (verb in the 3rd person: *você pode*) | tu (verb in the 2nd person: *podes*) |
| file | arquivo | ficheiro |
| folder | pasta | pasta |
| save | salvar | guardar |
| print | imprimir | imprimir |
| screen | tela | ecrã |
| list | lista | lista |
| system | sistema | sistema |
| delete | excluir | eliminar |
| download | baixar | transferir |
| settings | configurações | definições |
| user | usuário | utilizador |
| tag | tag | etiqueta |
| duplicate (noun) | duplicata | duplicado |
| foundry | fundidora | fundição |
| -ing form ("loading…") | carregando… | a carregar… |

Names of the months (lower case in both): janeiro, fevereiro, março, abril,
maio, junho, julho, agosto, setembro, outubro, novembro, dezembro. The two
spell them the same; the abbreviations follow `Intl.DateTimeFormat`.

## German: to settle in E59.4

`de.json` says these terms in more than one way today. They are listed here
and not changed; E59.4 picks one word and changes the catalog.

| Term | Ways `de.json` says it | Keys (examples) |
|---|---|---|
| style | *Schnitt* (most), *Stil* | `info.names.style` = Schnitt; `info.style.title` = Stil |
| weight | *Stärke*, *Gewicht* | `info.style.weight` = Stärke; `axes.pinDefaultName`, `axes.scrubHint`, `family.weightRamp`, `family.weightRampHint` = Gewicht |
| glyph | *Glyphe*, *Zeichen* | `glyphs.noFace` = Glyphen; `preview.hints.detected`, `home.rendersText.hide.*` = Zeichen (for "glyph") |
| specimen | *Schriftmuster*, *Schriftprobe*, *Muster* | `settings.lead.appearance` = Schriftmuster; `family.hero` = Schriftprobe; `axes.scrubHint`, `family.railPreviewing` = Muster |
| foundry | *Schriftgießerei*, *Schriftenhaus*, *Schriftenhersteller* | `foundries.heading` = Schriftgießereien; `info.names.foundry` = Schriftenhaus; `rules.dimensions.foundry` = Schriftenhersteller |
| line height | *Zeilenabstand*, *Zeilenhöhe* | `preview.lineHeight` = Zeilenabstand; `home.bodySize` = Zeilenhöhe |
| tag (verb) | *taggen*, *verschlagworten* | `home.actions.tag` = taggen; `shortcuts.rows.tag` = Verschlagworten |
| you (address) | *du* (most), *Sie* in 28 strings | `catalogs.off`, `catalogs.empty`, `chips.rendersText`, `family.textHint`, `setup.updates.*`, `settings.mcp.*`, `settings.localApi.tokenHint`, `duplicatesModule.policy.defaultLoaded` |

The table above uses the word `de.json` uses most (Schnitt, Stärke, Glyphe,
Schriftmuster, Schriftgießerei, Zeilenabstand, taggen, du), until E59.4
decides.
