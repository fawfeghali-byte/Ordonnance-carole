// Mise en forme par case : gras, souligné, police, taille, position (gauche, centre, droite).
// Une ligne de médicament est imprimée d'un seul tenant : sa position vaut pour toute la ligne (clé « line »).
// Une case suit d'abord son propre style (ordonnance ou modèle), puis celui des Réglages, puis les réglages généraux.
import { h } from './util.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { FONT_CHOICES } from './defaults.js';

export const SIZE_MIN = 7;
export const SIZE_MAX = 14;
export const MED_PARTS = [['drug', 'Médicament'], ['dose', 'Dose'], ['freq', 'Fréquence'], ['duration', 'Durée']];

// Style final : { b, u, font, size }. `size` : taille propre à la case dans la calibration (0 = taille générale).
export const resolveStyle = (settings, key, own, size) => ({
  b: !!settings.bold,
  u: false,
  font: settings.fontFamily,
  size: size || settings.fontSize,
  ...(settings.styles?.[key] || {}),
  ...(own || {}),
});

// Cases que l'on peut mettre en forme : les 4 parties d'une ligne de médicament, puis chaque champ (une date = une case).
export function styleTargets(layout) {
  const med = layout.fields.find((f) => f.kind === 'med');
  const out = MED_PARTS.map(([k, label]) => ({ key: 'med.' + k, label, size: med?.size || 0, align: med?.align || 'left', line: true }));
  const seen = new Set();
  for (const f of layout.fields) {
    const key = f.from || f.id;
    if (f.kind !== 'text' || f.on === false || f.legacy || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label: f.from ? f.fromLabel || f.label : f.label, size: f.size || 0, align: f.from ? null : f.align || 'left' }); // date : trois petites cases, pas de position
  }
  return out;
}

// Barre de mise en forme. show({ label, base, get(), put(style|null), line }) choisit la case ; show(null) la libère.
// base.a : position de départ (absente si la case n'en a pas) ; line : { get, put } de la ligne entière.
export function styleBar({ hint = '' } = {}) {
  let target = null;
  const now = () => ({ ...target.base, ...(target.get() || {}), ...(target.line?.get() || {}) });
  const set = (k, v) => {
    if (!target) return;
    const to = (k === 'a' && target.line) || target;
    const own = { ...(to.get() || {}) };
    if (v === target.base[k]) delete own[k];
    else own[k] = v;
    to.put(Object.keys(own).length ? own : null);
    paint();
  };
  const btn = (cls, text, title, onclick) => h('button', { type: 'button', class: 'sb-btn ' + cls, title, 'aria-label': title, onclick }, text);
  const bold = btn('sb-b', 'B', 'Gras', () => set('b', !now().b));
  const under = btn('sb-u', 'U', 'Souligné', () => set('u', !now().u));
  const font = h('select', { class: 'input sb-font', title: 'Police', 'aria-label': 'Police', onchange: () => set('font', font.value) }, FONT_CHOICES.map(([v, l]) => h('option', { value: v }, l)));
  const step = (d) => set('size', Math.min(SIZE_MAX, Math.max(SIZE_MIN, now().size + d)));
  const less = btn('sb-less', '−', 'Plus petit', () => step(-1));
  const more = btn('sb-more', '+', 'Plus grand', () => step(1));
  const size = h('span', { class: 'sb-size', 'aria-live': 'polite' });
  const reset = btn('sb-reset', 'Normal', 'Enlever la mise en forme de cette case', () => {
    if (target.get()) target.put(null);
    if (target.line?.get()) target.line.put(null);
    paint();
  });
  const aligns = [['left', 'Aligner à gauche'], ['center', 'Centrer'], ['right', 'Aligner à droite']].map(([a, title]) => {
    const b = btn('sb-a', icon('align-' + a), title, () => set('a', a));
    b.dataset.a = a;
    return b;
  });
  const name = h('span', { class: 'sb-name' });
  const el = h('div', { class: 'stylebar', role: 'toolbar', 'aria-label': 'Mise en forme' }, name, h('div', { class: 'sb-tools' }, bold, under, h('div', { class: 'sb-aligns' }, aligns), font, h('div', { class: 'sb-sizes' }, less, size, more), reset));
  // Garder le curseur (et le clavier du téléphone) dans la case pendant qu'on touche les boutons.
  el.addEventListener('mousedown', (e) => e.target.closest('button') && e.preventDefault());

  function paint() {
    el.classList.toggle('on', !!target);
    for (const c of [bold, under, font, less, more, reset]) c.disabled = !target;
    name.textContent = target ? t(target.label) : t(hint);
    for (const b of aligns) b.disabled = !target || !target.base.a;
    if (!target) {
      size.textContent = '–';
      for (const c of [bold, under, ...aligns]) c.setAttribute('aria-pressed', 'false');
      return;
    }
    const s = now();
    bold.setAttribute('aria-pressed', String(!!s.b));
    under.setAttribute('aria-pressed', String(!!s.u));
    for (const b of aligns) b.setAttribute('aria-pressed', String(s.a === b.dataset.a));
    font.value = s.font;
    size.textContent = s.size;
    less.disabled = s.size <= SIZE_MIN;
    more.disabled = s.size >= SIZE_MAX;
    reset.disabled = !target.get() && !target.line?.get();
  }
  paint();
  return { el, show: (x) => ((target = x), paint()), toggle: (k) => target && set(k, !now()[k]) };
}

// Hauteur du clavier de la tablette ou du téléphone : la barre se place juste au-dessus.
const vv = window.visualViewport;
const placeBar = () => {
  const hidden = document.documentElement.clientHeight - vv.height - vv.offsetTop;
  document.documentElement.style.setProperty('--keyboard', (hidden > 60 && vv.scale === 1 ? Math.round(hidden) : 0) + 'px');
};
if (vv) for (const ev of ['resize', 'scroll']) vv.addEventListener(ev, placeBar);
