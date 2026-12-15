// The demo library (E64.5): the showcase the browser demo of the website starts on.
// 36 families, each face a real file of fixtures/fonts/ (OFL, Apache or UFL only), which
// the demo build copies to `fmfont/<id>` unchanged (scripts/demo/demo-fonts.mjs). It is a
// fixture of its own beside the mock's sample and wall libraries, which it leaves as they
// are; it is built by the wall's builder from a table of its own.
//
// Unlike the wall, the demo claims only what its files hold: one face per file (a
// variable file is one face with its real `fvar` axes), and Cyrillic, Greek and the
// Latin reach only where the file maps those letters (mockDemo.test.ts reads every file
// to prove it). So the language filter and the Serbian pangram show something true.
//
// This module imports types only and the wall's builder, so Node (the Vite config, the
// demo script, the Playwright specs) can load it.
import type { FaceId, FeatureInfo } from './types.ts';
import { WALL_FAMILIES, WGHT, wallLibrary, type WallFamily, type WallLibrary } from './mockWall.ts';

/** Family ids of the demo: `DEMO_FAMILY_BASE + index`, apart from the wall's (500+). */
export const DEMO_FAMILY_BASE = 700;

/** A family of the wall as the demo shows it: its facts, the demo's styles and files. */
function fromWall(name: string, patch: Partial<WallFamily>): WallFamily {
  const f = WALL_FAMILIES.find((w) => w.name === name);
  if (!f) throw new Error(`The wall has no family ${name}.`);
  // The wall's script claims are its own; the demo names them again only where true. The
  // wall's axes are the files' own (the build checks them).
  const facts: WallFamily = { ...f };
  delete facts.cyrl;
  delete facts.grek;
  delete facts.viet;
  delete facts.files;
  return { ...facts, ...patch };
}

/** The demo's families, in list order: the first screen mixes classes and scripts. */
export const DEMO_FAMILIES: WallFamily[] = [
  fromWall('Ubuntu', { styles: ['Regular'], cyrl: true, grek: true }),
  fromWall('Crimson Pro', { lacks: 'ſ', styles: ['Regular'], axes: [WGHT(200, 400, 900)] }),
  fromWall('JetBrains Mono', { lacks: 'Ĳĳ', styles: ['Bold'], cyrl: true, grek: true }),
  fromWall('Bebas Neue', { lacks: 'ſ', styles: ['Regular'] }),
  fromWall('Plus Jakarta Sans', {
    lacks: '\u00adĲĳŉſ',
    styles: ['ExtraLight Italic', 'Light', 'Medium'],
    files: {
      'ExtraLight Italic': 'fontshare/plus-jakarta-sans/PlusJakartaSans-ExtraLightItalic.otf',
      Medium: 'google-static/plusjakartasans/PlusJakartaSans-Medium.ttf',
    },
  }),
  fromWall('Roboto Slab', { lacks: '\u00ad', styles: ['ExtraBold'], cyrl: true, grek: true }),
  fromWall('Clicker Script', { styles: ['Regular'] }),
  {
    name: 'Comfortaa',
    lacks: 'ŉ',
    bucket: 'variable',
    class: 'sans',
    designer: 'Johan Aakerlund',
    foundry: 'Johan Aakerlund',
    year: 2011,
    license: 'ofl',
    file: 'google-repo/comfortaa/Comfortaa[wght].ttf',
    styles: ['Regular'],
    reach: 'european',
    cyrl: true,
    grek: true,
    axes: [WGHT(300, 400, 700)],
  },
  fromWall('Libre Baskerville', {
    lacks: '\u00adŉſ',
    styles: ['Regular'],
    axes: [WGHT(400, 400, 700)],
  }),
  fromWall('Press Start 2P', { lacks: 'ŉŢţ', styles: ['Regular'], cyrl: true, grek: true }),
  {
    name: 'Mulish',
    lacks: 'ĳſ',
    bucket: 'variable',
    class: 'sans',
    designer: 'Vernon Adams',
    foundry: 'Cyreal',
    year: 2011,
    license: 'ofl',
    file: 'google-repo/mulish/Mulish[wght].ttf',
    styles: ['Regular'],
    reach: 'european',
    cyrl: true,
    axes: [WGHT(200, 200, 1000)],
  },
  fromWall('Asap Sharp', { lacks: '\u00ad', styles: ['Regular'] }),
  fromWall('Ubuntu Mono', { styles: ['Bold'], cyrl: true, grek: true }),
  fromWall('Instrument Serif', { lacks: '¤¦¬\u00ad±²³µ¹¼½¾', styles: ['Italic'] }),
  {
    name: 'Tuffy',
    lacks: '\u00a0Ґґ',
    bucket: 'sans',
    class: 'sans',
    designer: 'Thatcher Ulrich',
    foundry: 'Thatcher Ulrich',
    year: 2011,
    license: 'ofl',
    file: 'google-repo/tuffy/Tuffy-BoldItalic.ttf',
    styles: ['Bold Italic'],
    reach: 'european',
    cyrl: true,
    grek: true,
  },
  fromWall('Labrada', { lacks: 'ĈĤĪĴĿŐŜŰſ', styles: ['Regular'], axes: [WGHT(100, 400, 900)] }),
  fromWall('Nosifer', { styles: ['Regular'] }),
  fromWall('Public Sans', {
    lacks: 'Ĳĳŉſ',
    styles: ['Bold', 'Black'],
    files: { Black: 'fontshare/public-sans/PublicSans-Black.otf' },
  }),
  fromWall('Hedvig Letters Serif', { lacks: '\u00adµĔĕĬĭĸĿŀŉŎŏŦŧſ', styles: ['Regular'] }),
  fromWall('Nunito', { lacks: 'ĳſ', styles: ['ExtraLight Italic'], cyrl: true }),
  fromWall('Oleo Script Swash Caps', { styles: ['Bold'], reach: 'western' }),
  {
    name: 'Libre Franklin',
    lacks: '\u00adſ',
    bucket: 'sans',
    class: 'sans',
    designer: 'Pablo Impallari',
    foundry: 'Impallari Type',
    year: 2015,
    license: 'ofl',
    file: 'google-static/librefranklin/LibreFranklin-ExtraBold.ttf',
    styles: ['ExtraBold'],
    reach: 'european',
    cyrl: true,
  },
  fromWall('Libre Bodoni', { lacks: 'ſ', styles: ['Regular'], axes: [WGHT(400, 400, 700)] }),
  fromWall('Atkinson Hyperlegible Mono', {
    lacks: '\u00adµĈĉĔĕĜĝĤĥĨĩĬĭĴĵĸĿŀŉŊŋŌōŎŏŖŗŜŝŦŧŨũŬŭſ',
    styles: ['Italic'],
  }),
  fromWall('Marcellus SC', { lacks: 'ſ', styles: ['Regular'] }),
  fromWall('DM Sans', {
    lacks: '\u00adĈĉĜĝĤĥĴĵĸŉŜŝŦŧſ',
    styles: ['Regular', 'Medium'],
    files: { Medium: 'google-static/dmsans/DMSans_18pt-Medium.ttf' },
  }),
  fromWall('Rammetto One', { lacks: '\u00adĔĕĜĝĤĥĬĭŉŊŋŌōŎŏŜŝŦŧŨũŬŭſ', styles: ['Regular'] }),
  fromWall('Petrona', { lacks: 'Ĳĳſ', styles: ['Regular'], axes: [WGHT(100, 400, 900)] }),
  {
    name: 'Nobile',
    lacks: 'ĔĕĬĭĲĳĸĿŀŉŎŏſҐґ',
    bucket: 'sans',
    class: 'sans',
    designer: 'Vernon Adams',
    foundry: 'Vernon Adams',
    year: 2010,
    license: 'ofl',
    file: 'google-repo/nobile/Nobile-Medium.ttf',
    styles: ['Medium'],
    reach: 'european',
    cyrl: true,
  },
  fromWall('Permanent Marker', { styles: ['Regular'] }),
  fromWall('Inconsolata', { lacks: 'Ĳĳŉſ', styles: ['SemiExpanded Bold'] }),
  fromWall('Tourney', { lacks: 'Ĳĳŉſ', styles: ['Italic'] }),
  fromWall('Epilogue', { lacks: 'Ĳĳŉſ', styles: ['Regular'], axes: [WGHT(100, 400, 900)] }),
  fromWall('Spline Sans', { lacks: 'ĈĉĜĝĤĥĴĵĸŉŜŝſ', styles: ['Light'] }),
  fromWall('Mona Sans', { lacks: '\u00adµĸŉŎŏſ', styles: ['Black Italic'] }),
  fromWall('Zeyada', { styles: ['Regular'] }),
];

/** Builds the demo library; `features` names the feature tags as the mock does. */
export function demoLibrary(features?: (...tags: string[]) => FeatureInfo[]): WallLibrary {
  return wallLibrary(features, DEMO_FAMILIES, DEMO_FAMILY_BASE);
}

/** One face of the demo and its file, for the build that copies the files. */
export interface DemoFont {
  id: FaceId;
  family: string;
  /** Under fixtures/fonts/. */
  file: string;
}

/** Every face of the demo with its fixture, in face id order. */
export function demoFonts(): DemoFont[] {
  const lib = demoLibrary();
  return lib.faces.map((d) => ({
    id: d.face.id,
    family: d.face.familyName,
    file: lib.fixtures.get(d.face.id)!,
  }));
}
