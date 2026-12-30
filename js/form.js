// Rendu du formulaire en millimètres : même code pour l'aperçu, la calibration et l'impression.
import { h } from './util.js';
import { t } from './i18n.js';
import { resolveStyle, MED_PARTS } from './style.js';

const PX_PER_MM = 96 / 25.4;
let ctx;

export function textWidthMm(text, pt, family, bold) {
  ctx ||= document.createElement('canvas').getContext('2d');
  ctx.font = `${bold ? 'bold ' : ''}${pt}pt ${family}`;
  return ctx.measureText(text).width / PX_PER_MM;
}

// Texte d'une case, découpé en morceaux de même style : [{ text, s: { b, u, font, size } }].
const sameStyle = (a, b) => a.b === b.b && a.u === b.u && a.font === b.font && a.size === b.size;
function runsOf(f, text, med, settings, styles) {
  if (f.kind !== 'med' || !med?.parts) {
    const key = f.from || f.id;
    return [{ text, s: f.kind === 'text' ? resolveStyle(settings, key, styles?.[key], f.size) : resolveStyle(settings, '', null, f.size) }];
  }
  const plain = resolveStyle(settings, '', null, f.size);
  const runs = [];
  const add = (txt, s) => {
    const last = runs[runs.length - 1];
    if (last && sameStyle(last.s, s)) last.text += txt;
    else runs.push({ text: txt, s });
  };
  med.parts.forEach((p, i) => {
    if (i) add(' – ', plain);
    add(p.text, resolveStyle(settings, 'med.' + p.key, p.style, f.size));
  });
  return runs;
}

// Ligne de médicament aux styles mélangés : on place les mots un à un, chaque ligne prend la hauteur de son plus grand texte.
function mixedOver(runs, sizes, field) {
  const LINE = 0.3528 * 1.15;
  let x = 0, tall = 0, total = 0, word = 0, wordPt = 0;
  const place = () => {
    if (x && x + word > field.w * 0.98) (total += tall * LINE), (x = 0), (tall = 0);
    // Un mot plus large que la case est coupé sur plusieurs lignes.
    while (word > field.w) (total += Math.max(tall, wordPt) * LINE), (word -= field.w), (tall = 0);
    x += word;
    tall = Math.max(tall, wordPt);
    word = wordPt = 0;
  };
  runs.forEach((r, i) => {
    for (const bit of r.text.split(/(\s+)/)) {
      if (!bit) continue;
      const w = textWidthMm(bit, sizes[i], r.s.font, r.s.b);
      if (/^\s/.test(bit)) place(), (x += w);
      else (word += w), (wordPt = Math.max(wordPt, sizes[i]));
    }
  });
  place();
  return total + tall * LINE > field.h + 0.01;
}

// Réduit légèrement la police si le texte dépasse ; signale un dépassement s'il ne tient toujours pas.
export function fit(runs, field, settings) {
  const at = (cut) => runs.map((r) => Math.max(Math.min(r.s.size, settings.minFontSize), r.s.size - cut));
  // Champ sur plusieurs lignes : capacité = largeur × nombre de lignes qui tiennent dans la hauteur.
  const room = (pt) => (field.wrap ? field.w * Math.max(1, Math.floor(field.h / (pt * 0.3528 * 1.15))) * 0.9 : field.w);
  const over = (sizes, slack = 0) => field.wrap && runs.length > 1 ? mixedOver(runs, sizes, field) : runs.reduce((w, r, i) => w + textWidthMm(r.text, sizes[i], r.s.font, r.s.b), 0) > room(Math.max(...sizes)) + slack;
  const most = Math.max(0, ...runs.map((r) => r.s.size - settings.minFontSize));
  let cut = 0;
  while (cut < most && over(at(cut))) cut = Math.min(most, cut + 0.25);
  const sizes = at(cut);
  return { sizes, overflow: over(sizes, 0.05) };
}

// Valeur d'un champ texte. Un champ « partie de date » (from + part) n'imprime que le jour, le mois ou l'année.
export function fieldValue(f, values) {
  const v = (values[f.from || f.id] || '').trim();
  return f.from && f.part != null ? v.split(/[\/.\-\s]+/)[f.part] || '' : v;
}

// Sens d'écriture d'un texte : celui de sa première lettre (arabe/hébreu → droite à gauche).
const STRONG = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]|([\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF])/;
export function isRtl(text) {
  const m = String(text || '').match(STRONG);
  return !!(m && m[1]);
}

const num = (id) => parseInt(id.replace(/\D/g, ''), 10) || 0;
export const slots = (layout, kind) =>
  layout.fields.filter((f) => f.kind === kind && f.on !== false).sort((a, b) => num(a.id) - num(b.id));
export const medsPerPage = (layout) => slots(layout, 'med').length || 1;

export const medText = (m) =>
  [m.drug, m.dose, m.freq, m.duration]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' – ');

// Découpe une ordonnance en formulaires (7 lignes de médicaments par formulaire par défaut).
export function splitPages(doc, layout) {
  const meds = (doc.meds || []).map((m) => ({
      text: medText(m),
      ns: !!m.ns,
      align: m.styles?.line?.a,
      parts: MED_PARTS.map(([key]) => ({ key, text: (m[key] || '').trim(), style: m.styles?.[key] })).filter((p) => p.text),
    })).filter((m) => m.text);
  const per = medsPerPage(layout);
  const pages = [];
  for (let i = 0; i < Math.max(meds.length, 1); i += per) pages.push({ values: doc.values || {}, styles: doc.styles, meds: meds.slice(i, i + per) });
  return { pages, count: meds.length, per };
}

const css = (s) => ({ fontFamily: s.font, fontWeight: s.b ? '700' : '400', textDecoration: s.u ? 'underline' : 'none' });

// opts: { scan, scanOpacity, guides, sample, onField(el, field) }
export function renderPage(layout, settings, page, opts = {}) {
  const { w, h: ph } = layout.page;
  const { dx = 0, dy = 0 } = layout.offset || {};
  const overflows = [];
  const el = h('div', { class: 'page' + (opts.guides ? ' guides' : ''), style: { width: w + 'mm', height: ph + 'mm', fontFamily: settings.fontFamily, fontWeight: settings.bold ? '700' : '400' } });
  if (opts.scan) el.append(h('img', { class: 'scan', src: opts.scan, alt: '', style: { opacity: opts.scanOpacity ?? 1 } }));
  if (opts.guides) {
    // Le cadre et les croix suivent le décalage de calibration : ils montrent où tombent les bords
    // de l'ordonnance par rapport au texte imprimé.
    el.append(h('div', { class: 'guide-frame', style: { left: dx + 'mm', top: dy + 'mm', width: w + 'mm', height: ph + 'mm', right: 'auto', bottom: 'auto' } }));
    for (const [gx, gy] of [[10, 10], [w - 10, 10], [10, ph - 10], [w - 10, ph - 10]])
      el.append(h('div', { class: 'guide-cross', style: { left: gx + dx + 'mm', top: gy + dy + 'mm' } }));
    el.append(h('div', { class: 'guide-note', style: { left: Math.max(4, 12 + dx) + 'mm', top: Math.max(4, 14 + dy) + 'mm' } }, `Test d'alignement — ${w} × ${ph} mm — les croix sont à 10 mm des bords`));
  }
  const medSlots = slots(layout, 'med');
  const nsSlots = slots(layout, 'ns');
  for (const f of layout.fields) {
    if (f.on === false || (f.legacy && opts.sample)) continue;
    let text = '';
    const med = f.kind === 'med' ? page.meds[medSlots.indexOf(f)] : null;
    if (f.kind === 'med') text = med?.text || '';
    else if (f.kind === 'ns') text = page.meds[nsSlots.indexOf(f)]?.ns ? 'X' : '';
    else text = fieldValue(f, page.values);
    let sample = false;
    if (!text && opts.sample) {
      text = f.kind === 'ns' ? 'X' : t(f.label);
      sample = true;
    }
    const rtl = f.kind !== 'ns' && isRtl(text);
    const runs = runsOf(f, text, med, settings, page.styles);
    const r = f.kind === 'ns' ? { sizes: [f.size || settings.fontSize], overflow: false } : fit(runs, f, settings);
    const mixed = runs.length > 1;
    // Position choisie par le médecin ; sinon celle de la case (un texte arabe part alors du bord droit).
    const key = f.from || f.id;
    const chosen = f.kind === 'med' ? med?.align || settings.styles?.['med.line']?.a : f.kind === 'text' && !f.from ? page.styles?.[key]?.a || settings.styles?.[key]?.a : null;
    const side = chosen || (f.align === 'center' ? 'center' : (f.align === 'right') !== rtl ? 'right' : 'left');
    if (r.overflow && !sample) overflows.push(f);
    const box = h(
      'div',
      {
        class: `f f-${f.kind}${f.wrap ? ' f-wrap' : ''}${r.overflow && !sample ? ' over' : ''}${sample ? ' sample' : ''}`,
        'data-id': f.id,
        style: {
          left: f.x + dx + 'mm',
          top: f.y + dy + 'mm',
          width: f.w + 'mm',
          height: f.h + 'mm',
          // Styles mélangés : la plus petite taille, sinon chaque ligne prendrait la hauteur du plus grand texte.
          fontSize: Math.min(...r.sizes) + 'pt',
          ...(f.kind === 'ns' || mixed ? null : css(runs[0].s)),
          // Texte arabe : il part du bord droit de la case et s'écrit de droite à gauche.
          justifyContent: { left: 'flex-start', center: 'center', right: 'flex-end' }[side],
        },
      },
      h('span', { dir: rtl ? 'rtl' : 'ltr', style: f.wrap ? { width: '100%', textAlign: side } : null },
        // Texte du médecin tel quel : jamais traduit ni remplacé par une icône.
        mixed ? runs.map((x, i) => h('span', { style: { ...css(x.s), fontSize: r.sizes[i] + 'pt' } }, document.createTextNode(x.text))) : document.createTextNode(text))
    );
    if (opts.guides) box.append(h('i', { class: 'guide-label' }, f.label));
    opts.onField?.(box, f);
    el.append(box);
  }
  return { el, overflows };
}

// Aperçu mis à l'échelle de son conteneur. Renvoie { el, scale() }.
// Un seul écouteur pour tous les aperçus ; ceux qui ont quitté la page sont oubliés.
const live = new Set();
let rafPending = false;
function applyAll() {
  rafPending = false;
  for (const a of live) if (!a()) live.delete(a);
}
addEventListener('resize', () => {
  if (!rafPending) (rafPending = true), requestAnimationFrame(applyAll);
});

export function scaled(pageEl, layout) {
  const wrap = h('div', { class: 'page-wrap' }, pageEl);
  const wpx = layout.page.w * PX_PER_MM;
  const hpx = layout.page.h * PX_PER_MM;
  let s = 1;
  let lastAvail = -1;
  let born = Date.now();
  const apply = () => {
    if (!wrap.isConnected) return Date.now() - born < 2000; // pas encore inséré : on garde un instant
    const avail = wrap.parentElement.clientWidth || wpx;
    if (avail === lastAvail) return true;
    lastAvail = avail;
    s = Math.min(avail / wpx, 2.2);
    pageEl.style.transform = `scale(${s})`;
    wrap.style.width = wpx * s + 'px';
    wrap.style.height = hpx * s + 'px';
    return true;
  };
  live.add(apply);
  queueMicrotask(apply);
  requestAnimationFrame(() => {
    born = 0;
    apply();
  });
  return { el: wrap, pxPerMm: () => s * PX_PER_MM, apply };
}

// Impression : uniquement le texte, aux dimensions exactes du formulaire, sans marges.
export function printPages(layout, settings, pages, { test = false, copies = 1 } = {}) {
  const root = document.getElementById('print-root');
  root.replaceChildren();
  let style = document.getElementById('print-page-size');
  if (!style) document.head.append((style = h('style', { id: 'print-page-size' })));
  style.textContent = `@page { size: ${layout.page.w}mm ${layout.page.h}mm; margin: 0; }`;
  for (const p of pages)
    for (let c = 0; c < copies; c++) root.append(renderPage(layout, settings, p, { guides: test, sample: test }).el);
  return new Promise((resolve) => {
    let finished = false;
    const mq = matchMedia('print');
    const onMq = (e) => !e.matches && done();
    const done = () => {
      if (finished) return;
      finished = true;
      removeEventListener('afterprint', done);
      mq.removeEventListener?.('change', onMq);
      root.replaceChildren();
      resolve();
    };
    // Fin d'impression : « afterprint », ou la sortie du mode impression selon le navigateur.
    addEventListener('afterprint', done);
    mq.addEventListener?.('change', onMq);
    // Laisse le navigateur mettre en page avant d'ouvrir la boîte d'impression.
    requestAnimationFrame(() =>
      setTimeout(() => {
        const t0 = Date.now();
        window.print();
        // Sur ordinateur, print() attend la fermeture de la fenêtre d'impression.
        if (Date.now() - t0 > 400) setTimeout(done, 0);
      }, 50)
    );
  });
}
