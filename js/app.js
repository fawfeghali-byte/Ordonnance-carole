import { h, toast, label as iconLabel, closeMenu } from './util.js';
import { logo, icon } from './icons.js';
import * as store from './store.js';
import { loadDrugs } from './drugs.js';
import { createEditor } from './editor.js';
import { t } from './i18n.js';
import { waiting } from './patients.js';
import { langSwitch, loginView, presetsView, historyView, resetHistory, openPatientOf, drugsView, settingsView, calibrationView } from './views.js';

const app = document.getElementById('app');
const TABS = [
  ['presets', 'Ordonnance', 'file-text'],
  ['history', 'Historique', 'clock'],
  ['drugs', 'Médicaments', 'pill'],
  ['settings', 'Réglages', 'settings'],
];
let tab = 'presets';
let editor = null; // écran de saisie en cours (conservé quand on change d'onglet)
let editorOpts = null;
const langEl = h('div');
let current = null;
const main = h('main');
const tabsEl = h('nav', { class: 'tabs' });
const waitingEl = h('span', { class: 'tab-count', hidden: true });
const accessEl = h('div', { class: 'note warn access', role: 'status', hidden: true });
const statusEl = h('button', { type: 'button', class: 'status', title: 'Synchronisation', onclick: () => store.syncNow() });

const nav = {
  go(t) {
    tab = t;
    render();
  },
  openEditor(opts) {
    const blocked = store.accessBlock();
    if (blocked) return void toast(blocked, 'error');
    editorOpts = {
      ...opts,
      onBack: () => ((editor = null), nav.go(opts.backTo || 'presets')),
      // Après impression : accueil ; depuis l'historique (renouveler / modifier) : dossier du patient.
      onPrinted: (msg, recordId, kind = 'success') => {
        editor = null;
        if (opts.backTo === 'history') {
          // Dossier du patient : celui de l'ordonnance enregistrée, sinon celui d'où l'on venait.
          if (!openPatientOf(recordId)) openPatientOf(null);
          nav.go('history');
        } else {
          resetHistory();
          nav.go('presets');
        }
        toast(msg, kind === 'success' ? 'success' : '');
      },
    };
    editor = createEditor(editorOpts);
    nav.go('presets');
  },
  pendingPatient: null, // « Nouvelle ordonnance » lancée depuis la fiche d'un patient
};

// Changement de langue : tout est reconstruit ; l'ordonnance en cours est conservée.
function relabel() {
  paintAccess();
  if (editor) editor = createEditor({ ...editorOpts, preset: editorOpts.preset && (store.get(editorOpts.preset.id) || editorOpts.preset) });
  paintStatus(store.getStatus());
  render();
}

function render() {
  closeMenu();
  langEl.replaceChildren(langSwitch(relabel));
  lockBtn.replaceChildren(iconLabel('🔒 Verrouiller'));
  homeBtn.title = t('Accueil');
  homeBtn.setAttribute('aria-label', t('Accueil'));
  tabsEl.replaceChildren(
    ...TABS.map(([id, label, ic]) =>
      h('button', { type: 'button', class: 'tab' + (id === tab || (id === 'settings' && tab === 'calibration') ? ' on' : ''), onclick: () => { if (id === 'history' && tab === 'history') resetHistory(); nav.go(id); } }, icon(ic), h('span', null, label), id === 'history' ? waitingEl : null)
    )
  );
  paintWaiting();
  if (tab === 'presets') current = editor || presetsView(nav);
  else if (tab === 'history') current = historyView(nav);
  else if (tab === 'drugs') current = drugsView();
  else if (tab === 'calibration') current = calibrationView(nav);
  else current = settingsView(nav);
  main.replaceChildren(current);
  scrollTo(0, 0);
}

const lockBtn = h('button', { type: 'button', class: 'btn small', onclick: () => lock() }, '🔒 Verrouiller');

// Le logo ramène à l'accueil ; on demande avant de quitter un travail non enregistré.
const homeBtn = h('button', { type: 'button', class: 'brand', onclick: goHome }, logo('sm'));
async function goHome() {
  for (const view of new Set([current, editor])) if (view?.confirmLeave && !(await view.confirmLeave())) return;
  editor = null;
  nav.pendingPatient = null;
  resetHistory();
  nav.go('presets');
}

function shell() {
  app.replaceChildren(
    h('header', { class: 'top' }, homeBtn, tabsEl, h('div', { class: 'spacer' }), statusEl, langEl, lockBtn),
    accessEl,
    main
  );
  paintAccess();
  tab = 'presets';
  editor = null;
  render();
  store.dedupeMyDrugs();
  loadDrugs().catch(() => toast('Liste des médicaments indisponible (hors ligne ?). La saisie reste possible.', 'error'));
  armIdle();
}

async function showLogin() {
  app.replaceChildren(await loginView(shell));
}

function lock() {
  store.lock();
  nav.pendingPatient = null;
  editor = null;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  document.getElementById('print-root').replaceChildren();
  showLogin();
}

// Verrouillage automatique après inactivité
let idleTimer;
function armIdle() {
  clearTimeout(idleTimer);
  if (!store.isUnlocked()) return;
  idleTimer = setTimeout(() => {
    if (store.isUnlocked()) {
      lock();
      toast('Session verrouillée après inactivité.');
    }
  }, store.settings().autoLockMin * 60000);
}
for (const ev of ['pointerdown', 'keydown', 'input', 'scroll']) addEventListener(ev, armIdle, { passive: true, capture: true });

// Pastille sur « Historique » : nombre d'ordonnances enregistrées qui attendent d'être imprimées.
function paintWaiting() {
  const n = store.isUnlocked() ? waiting().length : 0;
  waitingEl.hidden = !n;
  waitingEl.textContent = n;
  waitingEl.title = t('À imprimer');
}

// Bandeau : abonnement suspendu, ou appareil trop longtemps hors ligne.
function paintAccess() {
  const text = store.ACCESS_TEXT[store.accessState()];
  accessEl.hidden = !text;
  accessEl.textContent = text ? t(text) : '';
}
store.onAccess(paintAccess);

function paintStatus(s) {
  const map = { off: ['', ''], syncing: ['Synchronisation…', 'busy'], ok: ['✔ Synchronisé', 'ok'], error: ['⚠ Non synchronisé', 'err'] };
  const [label, cls] = map[s.state] || map.off;
  statusEl.replaceChildren(iconLabel(label));
  statusEl.className = 'status ' + cls;
  statusEl.hidden = s.state !== 'error'; // visible uniquement en cas de problème
  statusEl.title = t(s.message || 'Synchroniser maintenant');
}
store.onStatus(paintStatus);

// Données reçues d'un autre appareil : rafraîchir la liste affichée (sans perturber une saisie en cours).
store.onChange(() => {
  paintWaiting();
  if (store.isUnlocked() && store.all('mydrug').length) store.dedupeMyDrugs();
  if (!store.isUnlocked() || !current?.repaint || document.querySelector('dialog[open]')) return;
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  current.repaint();
});

if (!window.isSecureContext || !crypto?.subtle) {
  app.replaceChildren(h('p', { class: 'boot' }, 'Cette application doit être ouverte en HTTPS (connexion sécurisée) pour chiffrer les données.'));
} else if (await store.resume()) shell();
else showLogin();
