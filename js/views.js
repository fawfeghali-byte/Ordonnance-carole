// Écrans : connexion, modèles, historique, médicaments, réglages, calibration.
import { h, norm, today, toast, dialog, confirmBox, promptBox, download, fmtDateTime, menuButton, closeMenu } from './util.js';
import * as store from './store.js';
import { t, getLang, setLang } from './i18n.js';
import { logo, icon as svgIcon } from './icons.js';
import { renderPage, scaled, printPages, splitPages, medText } from './form.js';
import { patients, searchPatients, patientValues, entryDate, docOf, notesFor, noteKeyOf, waiting, setPrinted } from './patients.js';
import { info as drugInfo, search as drugSearch, bgBadge } from './drugs.js';
import { emptyDoc, emptyMed, docFromPreset, folderSelect } from './editor.js';
import { styleBar, styleTargets, resolveStyle } from './style.js';
import { pagesToPdf, zip, safeName } from './pdf.js';
import { DEFAULT_LAYOUT, FORM_LAYOUT, PRINT_POSITIONS, REF_OFFSET, FONT_CHOICES, DURATIONS, DURATION_DATES } from './defaults.js';

const busy = async (btn, fn) => {
  const label = [...btn.childNodes];
  btn.disabled = true;
  btn.classList.add('loading');
  btn.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), t('Un instant…'));
  try {
    await fn();
  } catch (e) {
    toast(e instanceof store.AppError ? e.message : 'Erreur : ' + (e.message || e), 'error');
  } finally {
    btn.disabled = false;
    btn.classList.remove('loading');
    btn.replaceChildren(...label);
  }
};

// Bascule Français / English
export const langSwitch = (onChange) =>
  h('div', { class: 'lang' }, ['fr', 'en'].map((l) => h('button', { type: 'button', class: 'lang-btn' + (getLang() === l ? ' on' : ''), 'aria-pressed': String(getLang() === l), onclick: () => { if (getLang() !== l) { setLang(l); onChange(); } } }, l === 'fr' ? 'Français' : 'English')));

// ======================= Connexion =======================
export async function loginView(onUnlocked) {
  const account = await store.localAccount();
  const cfg = store.syncConfig();
  const closed = cfg.enabled && window.ORDONNANCE_CONFIG?.allowNewAccount === false; // création de compte masquée
  let mode = account || cfg.enabled ? 'login' : 'create';
  const root = h('div', { class: 'login' });

  // Autre compte sur cet appareil : demander avant d'abandonner des modifications non synchronisées.
  const orConfirm = async (run) => {
    try {
      await run(false);
    } catch (e) {
      if (!(e instanceof store.UnsyncedError)) throw e;
      if (!(await confirmBox('Changer de compte', t(e.message) + ' ' + t('Continuer quand même ?'), 'Continuer', true))) return;
      await run(true);
    }
    onUnlocked();
  };

  // Mot de passe oublié : 1) e-mail, 2) code reçu + nouveau mot de passe.
  let typedEmail = account?.email || '';
  let ticket = null;
  const forgotForm = () => {
    const email = h('input', { class: 'input', type: 'email', autocomplete: 'username', value: typedEmail, placeholder: 'docteur@exemple.com', required: true });
    const code = h('input', { class: 'input code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 12, required: true });
    const pw = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true });
    const pw2 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true });
    const submit = h('button', { class: 'btn primary big', type: 'submit' }, ticket ? 'Changer le mot de passe' : 'Recevoir le code');
    const resend = h('button', { type: 'button', class: 'link', onclick: () => busy(resend, async () => ((ticket = await store.requestReset(typedEmail)), toast('Nouveau code envoyé.'))) }, 'Renvoyer un code');
    return h(
      'form',
      {
        class: 'login-card',
        onsubmit: (e) => {
          e.preventDefault();
          if (ticket && pw.value !== pw2.value) return toast('Les deux mots de passe ne sont pas identiques.', 'error');
          busy(submit, async () => {
            if (ticket) return orConfirm((force) => store.confirmReset(ticket, code.value, pw.value, force));
            ticket = await store.requestReset(email.value);
            typedEmail = ticket.email;
            paint();
          });
        },
      },
      langSwitch(paint),
      h('h1', null, 'Mot de passe oublié'),
      h('p', { class: 'hint center' }, ticket ? 'Si un compte existe avec cette adresse, un code vient d’y être envoyé. Pensez à regarder dans les courriers indésirables.' : 'Un code à usage unique vous sera envoyé par e-mail.'),
      ticket
        ? [
            h('label', { class: 'field' }, h('span', null, 'Code reçu par e-mail'), code),
            h('label', { class: 'field' }, h('span', null, 'Nouveau mot de passe (10 caractères minimum)'), pw),
            h('label', { class: 'field' }, h('span', null, 'Confirmer le nouveau mot de passe'), pw2),
          ]
        : h('label', { class: 'field' }, h('span', null, 'E-mail'), email),
      submit,
      ticket ? resend : null,
      h('button', { type: 'button', class: 'link', onclick: () => ((ticket = null), (mode = 'login'), paint()) }, 'Retour à la connexion')
    );
  };

  const paint = () => {
    const email = h('input', { class: 'input', type: 'email', autocomplete: 'username', value: typedEmail, placeholder: 'docteur@exemple.com', required: true });
    const pw = h('input', { class: 'input', type: 'password', autocomplete: mode === 'create' ? 'new-password' : 'current-password', required: true });
    const pw2 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
    const submit = h('button', { class: 'btn primary big', type: 'submit' }, mode === 'create' ? 'Créer mon accès' : 'Se connecter');
    const form = mode === 'forgot' ? forgotForm() : h(
      'form',
      {
        class: 'login-card',
        onsubmit: (e) => {
          e.preventDefault();
          if (mode === 'create' && pw.value !== pw2.value) return toast('Les deux mots de passe ne sont pas identiques.', 'error');
          busy(submit, () => orConfirm((force) => store.unlock(email.value, pw.value, mode, force)));
        },
      },
      langSwitch(paint),
      h('h1', null, mode === 'create' ? 'Créer votre accès' : 'Bon retour'),
      h('p', { class: 'hint center' }, mode === 'create' ? 'Première utilisation : choisissez votre e-mail et un mot de passe.' : 'Accès réservé aux médecins.'),
      h('label', { class: 'field' }, h('span', null, 'E-mail'), email),
      h('label', { class: 'field' }, h('span', null, 'Mot de passe'), pw),
      mode === 'create' ? h('label', { class: 'field' }, h('span', null, 'Confirmer le mot de passe'), pw2) : null,
      mode === 'create'
        ? h('div', { class: 'note warn' }, cfg.enabled ? 'Utilisez une adresse e-mail que vous consultez : le code pour changer un mot de passe oublié y sera envoyé.' : 'Ce mot de passe chiffre toutes les données. Personne ne peut le récupérer s’il est oublié : notez-le en lieu sûr et faites des sauvegardes régulières (Réglages › Sauvegarde).')
        : null,
      submit,
      mode === 'login' && cfg.enabled
        ? h('button', { type: 'button', class: 'link', onclick: () => ((typedEmail = email.value.trim() || typedEmail), (ticket = null), (mode = 'forgot'), paint()) }, 'Mot de passe oublié ?')
        : null,
      closed || (account && !cfg.enabled)
        ? null
        : h('button', { type: 'button', class: 'link', onclick: () => ((mode = mode === 'create' ? 'login' : 'create'), paint()) }, mode === 'create' ? 'J’ai déjà un accès : me connecter' : 'Première utilisation ? Créer mon accès'),
      h('p', { class: 'hint center' }, cfg.enabled ? 'Synchronisation activée — données chiffrées.' : 'Mode local : les données restent chiffrées sur cet appareil (synchronisation non configurée).')
    );
    const perk = (ic, title, text) => h('li', null, svgIcon(ic), h('div', null, h('b', null, title), h('span', null, text)));
    const brand = h(
      'aside',
      { class: 'login-brand' },
      h('div', { class: 'login-brand-top' }, logo('md'), h('span', { class: 'brand-name' }, 'Cursive')),
      h('h2', null, 'Vos ordonnances, prêtes en quelques clics.'),
      h(
        'ul',
        { class: 'perks' },
        perk('layers', 'Modèles réutilisables', 'Choisissez un modèle, ajoutez le patient, imprimez.'),
        perk('target', 'Impression au millimètre', 'Le texte tombe dans les cases du formulaire officiel.'),
        perk('shield', 'Données chiffrées', 'Protégées par votre mot de passe, sur tous vos appareils.')
      )
    );
    root.replaceChildren(h('div', { class: 'login-shell' }, brand, form));
    (account ? pw : email).focus();
  };
  paint();
  return root;
}

// ======================= Modèles (accueil) =======================
const pv = { filter: 'all', q: '' };

export function presetsView(nav) {
  const root = h('div', { class: 'view' });
  const folders = () => store.all('folder').sort((a, b) => a.data.name.localeCompare(b.data.name));
  const folderName = (id) => store.get(id)?.data.name || '';

  const use = (p) => {
    const doc = docFromPreset(p);
    const fromFolder = !!nav.pendingPatient; // lancée depuis le dossier d'un patient : on y revient ensuite
    if (fromFolder) Object.assign(doc.values, nav.pendingPatient);
    nav.pendingPatient = null;
    nav.openEditor({ mode: 'ordonnance', preset: p, doc, ...(fromFolder ? { backTo: 'history', backLabel: '← Retour' } : {}) });
  };
  const edit = (p) => nav.openEditor({ mode: 'preset', preset: p, doc: p ? { values: {}, ...structuredClone(p.data.doc), meds: [...structuredClone(p.data.doc.meds || []), emptyMed()] } : emptyDoc() });
  const patch = (p, d) => store.put('preset', { ...p.data, ...d }, p.id).then(paint);

  async function manageFolders() {
    const list = h('div', { class: 'rows' });
    const fill = () =>
      list.replaceChildren(
        ...folders().map((f) =>
          h(
            'div',
            { class: 'row' },
            h('div', { class: 'grow', dir: 'auto' }, f.data.name),
            h('button', { type: 'button', class: 'btn small', onclick: async () => { const n = await promptBox('Renommer le dossier', 'Nom', f.data.name); if (n) (await store.put('folder', { name: n }, f.id), fill()); } }, 'Renommer'),
            h('button', { type: 'button', class: 'btn small danger', onclick: async () => {
              if (!(await confirmBox('Supprimer le dossier', `Supprimer « ${f.data.name} » ? Les modèles qu'il contient ne sont pas supprimés.`, 'Supprimer', true))) return;
              for (const p of store.all('preset').filter((p) => p.data.folderId === f.id)) await store.put('preset', { ...p.data, folderId: '' }, p.id);
              await store.remove(f.id);
              if (pv.filter === f.id) pv.filter = 'all';
              fill();
            } }, 'Supprimer')
          )
        ),
        folders().length ? '' : h('p', { class: 'hint' }, 'Aucun dossier pour le moment.')
      );
    fill();
    await dialog({
      title: 'Dossiers',
      body: [list, h('button', { type: 'button', class: 'btn', onclick: async () => { const n = await promptBox('Nouveau dossier', 'Nom du dossier (ex. Diabétologie)'); if (n) (await store.put('folder', { name: n }), fill()); } }, '＋ Nouveau dossier')],
      buttons: [{ label: 'Fermer', value: true, class: 'primary' }],
    });
    paint();
  }

  function card(p) {
    const meds = (p.data.doc.meds || []).map((m) => m.drug).filter(Boolean);
    const menu = menuButton([
      ['Modifier', () => edit(p)],
      ['Renommer', async () => { const n = await promptBox('Renommer le modèle', 'Nom', p.data.name); if (n) patch(p, { name: n }); }],
      ['Dupliquer', () => store.put('preset', { ...structuredClone(p.data), name: p.data.name + ' (copie)', favorite: false }).then(paint)],
      ['Déplacer…', async () => {
        const sel = folderSelect(p.data.folderId);
        if (await dialog({ title: 'Déplacer le modèle', body: h('label', { class: 'field' }, h('span', null, 'Dossier'), sel), buttons: [{ label: 'Annuler', value: null }, { label: 'Déplacer', value: true, class: 'primary' }] })) patch(p, { folderId: sel.value });
      }],
      ['Supprimer', async () => { if (await confirmBox('Supprimer le modèle', `Supprimer définitivement « ${p.data.name} » ?`, 'Supprimer', true)) store.remove(p.id).then(paint); }, 'danger-text'],
    ]);
    return h(
      'div',
      { class: 'pcard', tabIndex: 0, role: 'button', onclick: () => use(p), onkeydown: (e) => e.key === 'Enter' && e.target === e.currentTarget && use(p) },
      h('div', { class: 'pcard-top' },
        h('button', { type: 'button', class: 'fav' + (p.data.favorite ? ' on' : ''), title: p.data.favorite ? 'Retirer des favoris' : 'Épingler en favori', onclick: (e) => (e.stopPropagation(), patch(p, { favorite: !p.data.favorite })) }, p.data.favorite ? '★' : '☆'),
        h('div', { class: 'pcard-name', dir: 'auto' }, p.data.name),
        menu
      ),
      h('div', { class: 'pcard-meds', dir: 'auto' }, meds.length ? meds.slice(0, 4).join(' · ') + (meds.length > 4 ? ` · +${meds.length - 4}` : '') : 'Aucun médicament'),
      h('div', { class: 'pcard-foot' }, folderName(p.data.folderId) ? h('span', { class: 'tag' }, folderName(p.data.folderId)) : h('span'), h('span', { class: 'use' }, 'Utiliser →'))
    );
  }

  function paint() {
    const chip = (id, label) => h('button', { type: 'button', class: 'chip' + (pv.filter === id ? ' on' : ''), onclick: () => ((pv.filter = id), paint()) }, label);
    const search = h('input', { class: 'input search', type: 'search', placeholder: 'Rechercher un modèle ou un médicament…', value: pv.q, dir: 'auto', oninput: () => ((pv.q = search.value), paintGrid()) });
    const grid = h('div', { class: 'pgrid' });
    const paintGrid = () => {
      const qq = norm(pv.q);
      const shown = qq ? list0().filter((p) => norm(p.data.name + ' ' + (p.data.doc.meds || []).map((m) => m.drug).join(' ')).includes(qq)) : list0();
      grid.replaceChildren(...shown.map(card));
      if (!shown.length) grid.append(h('p', { class: 'empty' }, store.all('preset').length ? 'Aucun modèle ne correspond.' : 'Aucun modèle pour le moment. Créez votre premier modèle, ou commencez par une ordonnance vierge.'));
    };
    const list0 = () => {
      let l = store.all('preset');
      if (pv.filter === 'fav') l = l.filter((p) => p.data.favorite);
      else if (pv.filter !== 'all') l = l.filter((p) => p.data.folderId === pv.filter);
      return l.sort((a, b) => !!b.data.favorite - !!a.data.favorite || a.data.name.localeCompare(b.data.name, 'fr'));
    };
    const pending = nav.pendingPatient;
    root.replaceChildren(...[
      pending
        ? h('div', { class: 'note info pending' },
            h('div', { dir: 'auto' }, t('Nouvelle ordonnance pour') + ' ', h('b', null, pending.patientName), ' — ' + t('choisissez un modèle ou une ordonnance vierge.')),
            h('button', { type: 'button', class: 'btn small', onclick: () => ((nav.pendingPatient = null), paint()) }, 'Annuler'))
        : null,
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', class: 'btn primary big', onclick: () => use(null) }, '＋ Ordonnance vierge'),
        h('button', { type: 'button', class: 'btn big', onclick: () => edit(null) }, '＋ Nouveau modèle'),
        search
      ),
      h('div', { class: 'chips' }, chip('all', 'Tous'), chip('fav', '★ Favoris'), folders().map((f) => chip(f.id, f.data.name)), h('button', { type: 'button', class: 'chip ghost', onclick: manageFolders }, '⚙ Dossiers')),
      grid,
    ].filter(Boolean));
    paintGrid();
  }
  paint();
  root.repaint = paint;
  return root;
}

// ======================= Historique : explorateur façon « Drive » =======================
// Dossiers = patients, fichiers = ordonnances imprimées. Fil d'Ariane, grille ou liste, tri, menu ⋯.
const VIEW_KEY = 'ordonnance-history-view';
const hv = { q: '', patient: null, entry: null, sort: 'recent', view: 'grid' };
try {
  hv.view = localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
} catch {}
export const resetHistory = () => Object.assign(hv, { patient: null, entry: null, q: '' });
// Ouvre le dossier du patient auquel appartient cette ordonnance (après renouvellement ou modification).
export function openPatientOf(recordId) {
  // Sans ordonnance enregistrée : rester dans le dossier ouvert avant l'ordonnance.
  if (!recordId) return (hv.entry = null), !!hv.patient;
  const p = patients().find((x) => x.entries.some((r) => r.id === recordId));
  if (!p) return false;
  Object.assign(hv, { patient: p.key, entry: null, q: '' });
  return true;
}

const ICONS = {
  folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2.5 6.2A1.7 1.7 0 0 1 4.2 4.5h5.1l2.1 2.1h8.4a1.7 1.7 0 0 1 1.7 1.7v9.5a1.7 1.7 0 0 1-1.7 1.7H4.2a1.7 1.7 0 0 1-1.7-1.7z"/></svg>',
  file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6.2 2.5h7.6l5 5v12.3a1.7 1.7 0 0 1-1.7 1.7H6.2a1.7 1.7 0 0 1-1.7-1.7V4.2a1.7 1.7 0 0 1 1.7-1.7z"/><path fill="#fff" opacity=".55" d="M13.8 2.5v5h5zM8 12h8v1.4H8zm0 3h8v1.4H8zm0 3h5v1.4H8z"/></svg>',
  grid: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 5h16v2.5H4zm0 5.75h16v2.5H4zM4 16.5h16V19H4z"/></svg>',
};
const icon = (name, cls = '') => {
  const s = h('span', { class: `ico ico-${name} ${cls}` });
  s.innerHTML = ICONS[name];
  return s;
};

const medsOf = (r) => (r.data.doc.meds || []).filter((m) => medText(m));
const countLabel = (n) => t(`${n} ordonnance${n > 1 ? 's' : ''}`);
const fileName = (r) => t('Ordonnance du') + ' ' + entryDate(r);
const sortDate = (r) => {
  const m = (r.data.date || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? new Date(+m[3], m[2] - 1, +m[1]).getTime() : r.data.at;
};

// Impression depuis l'historique, à l'identique (même date, mêmes lignes) : n'ajoute rien à l'historique.
// Une ordonnance en attente quitte la liste « À imprimer » une fois l'impression confirmée.
async function reprint({ id, data }) {
  const blocked = store.accessBlock();
  if (blocked) return void toast(blocked, 'error');
  const wasWaiting = !!data.toPrint;
  // Elle a pu être corrigée ou déjà imprimée sur un autre ordinateur il y a un instant.
  if (wasWaiting) await store.syncFresh();
  const r = store.get(id);
  if (!r) return void toast('Cette ordonnance a été supprimée.', 'error');
  if (wasWaiting && !r.data.toPrint && !(await confirmBox('Déjà imprimée', 'Cette ordonnance vient d’être imprimée sur un autre appareil. L’imprimer encore ?', 'Imprimer'))) return;
  const layout = store.layout();
  const settings = store.settings();
  const { pages } = splitPages({ ...docOf(r), split: true }, layout);
  const copies = settings.printerType === 'inkjet' ? Math.max(1, Math.min(3, settings.copies)) : 1;
  const sheets = pages.length * copies;
  if (sheets > 1 && !(await confirmBox('Prêt à imprimer', `${sheets} feuilles vont être imprimées. Placez les feuillets dans le bac, dans l’ordre.`, 'Imprimer'))) return;
  await printPages(layout, settings, pages, { copies });
  if (!r.data.toPrint) return;
  const done =
    settings.afterPrint === 'save' ||
    (await dialog({
      title: 'Ordonnance bien imprimée ?',
      body: h('p', { class: 'hint', dir: 'auto' }, (r.data.patient || t('(sans nom)')) + ' — ' + entryDate(r)),
      buttons: [{ label: 'Pas encore', value: null }, { label: '✔ Oui, imprimée', value: true, class: 'primary', autofocus: true }],
    }));
  if (!done) return;
  await store.syncFresh(); // ne pas écraser une correction arrivée pendant l'impression
  await setPrinted(id, true);
  toast('Retirée de la liste « À imprimer ».', 'success');
}

// Téléchargement : un PDF par ordonnance ; un dossier patient = un ZIP de ces PDF.
const pdfOf = (r) => {
  const layout = store.previewLayout();
  return pagesToPdf(layout, store.settings(), splitPages({ ...docOf(r), split: true }, layout).pages, store.scan());
};
const pdfName = (r) => {
  const d = (r.data.date || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const at = new Date(r.data.at);
  const [y, m, j] = d ? [d[3], d[2], d[1]] : [at.getFullYear(), at.getMonth() + 1, at.getDate()];
  return (safeName(r.data.patient || '') || t('sans nom')) + ` ${y}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`; // année d'abord : les fichiers se rangent par date
};
let downloading = false;
async function downloadFile(make) {
  if (downloading) return;
  downloading = true;
  try {
    const [name, blob] = await make();
    download(name, blob, blob.type);
    toast('Téléchargé. Ce fichier contient des données de patient : gardez-le en lieu sûr.', 'success');
  } catch {
    toast('Téléchargement impossible. Vérifiez la connexion, puis réessayez.', 'error');
  } finally {
    downloading = false;
  }
}
const downloadOne = (r) => downloadFile(async () => [pdfName(r) + '.pdf', await pdfOf(r)]);
const downloadFolder = (p) =>
  downloadFile(async () => {
    if (p.entries.length > 5) toast('Préparation du dossier…');
    const dir = safeName(p.name || '') || t('sans nom');
    const used = new Map();
    const files = [];
    for (const r of [...p.entries].sort((a, b) => a.data.at - b.data.at)) {
      const base = pdfName(r);
      const n = (used.get(base) || 0) + 1;
      used.set(base, n);
      files.push({ name: `${dir}/${base}${n > 1 ? ` (${n})` : ''}.pdf`, blob: await pdfOf(r) });
    }
    return [dir + '.zip', await zip(files)];
  });

// Petit aperçu de la première page, comme une vignette de fichier.
function thumbnail(r) {
  const layout = store.previewLayout();
  const settings = store.settings();
  const { pages } = splitPages({ ...docOf(r), split: true }, layout);
  const { el } = renderPage(layout, settings, pages[0], { scan: store.scan(), scanOpacity: settings.scanOpacity });
  const box = h('div', { class: 'thumb' });
  box.append(scaled(el, layout).el);
  if (pages.length > 1) box.append(h('span', { class: 'thumb-badge' }, `${pages.length} ×`));
  return box;
}

const todoTag = () => h('span', { class: 'todo-tag' }, 'À imprimer');
const menu = (items) => menuButton(items);

// Élément cliquable (dossier ou fichier), ouvrable au clavier.
const item = (cls, open, ...kids) =>
  h('div', { class: cls, tabIndex: 0, role: 'button', onclick: open, onkeydown: (e) => e.key === 'Enter' && e.target === e.currentTarget && open() }, ...kids);

export function historyView(nav) {
  const root = h('div', { class: 'view drive' });
  const go = (patient, entry = null) => {
    Object.assign(hv, { patient, entry });
    paint();
  };

  const openEditor = (r, renew) => {
    const doc = structuredClone(docOf(r));
    if (renew) {
      doc.values.date = today();
      for (const k of DURATION_DATES) delete doc.values[k]; // dates de l'ancienne période : à ressaisir
    }
    doc.split = true;
    doc.meds = [...(doc.meds || []).filter((m) => medText(m)), emptyMed()];
    const who = r.data.patient || 'sans nom';
    nav.openEditor({ mode: 'ordonnance', preset: null, presetName: r.data.presetName, doc, title: (renew ? 'Renouvellement — ' : 'Modification — ') + who, backTo: 'history', backLabel: '← Retour', historyId: renew ? null : r.id, sourceId: r.id });
  };
  const printIt = (r) => reprint(r).then(() => root.isConnected && paint());
  const newFor = (p) => {
    nav.pendingPatient = patientValues(p);
    nav.go('presets');
  };
  const delEntry = async (r) => {
    if (!(await confirmBox('Supprimer', 'Supprimer cette ordonnance de l’historique ?', 'Supprimer', true))) return;
    await store.remove(r.id);
    hv.entry = null;
    paint();
  };
  const delPatient = async (p) => {
    if (!(await confirmBox('Supprimer le dossier', `Supprimer le dossier « ${p.name || t('(sans nom)')} » et ses ${p.entries.length} ordonnance(s) ?`, 'Supprimer', true))) return;
    for (const r of p.entries) await store.remove(r.id);
    go(null);
  };
  const fileMenu = (r) =>
    menu([
      ['Ouvrir', () => go(hv.patient || keyOf(r), r.id)],
      [r.data.toPrint ? '🖨 Imprimer' : '🖨 Ré-imprimer', () => printIt(r)],
      ['↻ Renouveler', () => openEditor(r, true)],
      ['✎ Modifier', () => openEditor(r, false)],
      ['⬇ Télécharger (PDF)', () => downloadOne(r)],
      [r.data.toPrint ? 'Marquer comme imprimée' : 'Remettre dans « À imprimer »', () => setPrinted(r.id, !!r.data.toPrint).then(paint)],
      ['Supprimer', () => delEntry(r), 'danger-text'],
    ]);
  const folderMenu = (p) =>
    menu([
      ['Ouvrir', () => go(p.key)],
      p.name ? ['＋ Nouvelle ordonnance', () => newFor(p)] : null,
      ['⬇ Télécharger le dossier', () => downloadFolder(p)],
      ['Supprimer le dossier', () => delPatient(p), 'danger-text'],
    ]);
  let keyOf = () => null;
  let nameOf = (r) => r.data.patient;

  // --- Barre : fil d'Ariane, recherche, tri, affichage ---
  function bar(crumbs, { search, actions } = {}) {
    const trail = h('nav', { class: 'crumbs', 'aria-label': 'Emplacement' });
    crumbs.forEach(([label, fn], i) => {
      if (i) trail.append(h('span', { class: 'sep' }, '›'));
      trail.append(fn ? h('button', { type: 'button', class: 'crumb', dir: 'auto', onclick: fn }, label) : h('span', { class: 'crumb current', dir: 'auto' }, label));
    });
    const tools = h('div', { class: 'drive-tools' });
    if (search) tools.append(search);
    if (!hv.entry) {
      tools.append(
        h(
          'select',
          { class: 'input sort', 'aria-label': 'Trier', onchange: (e) => ((hv.sort = e.target.value), paint()) },
          [['recent', 'Plus récents'], ['old', 'Plus anciens'], ['name', 'Nom (A → Z)']].map(([v, l]) => h('option', { value: v, selected: hv.sort === v }, l))
        ),
        h(
          'div',
          { class: 'seg' },
          ['grid', 'list'].map((v) =>
            h(
              'button',
              {
                type: 'button',
                class: 'seg-btn' + (hv.view === v ? ' on' : ''),
                title: v === 'grid' ? 'Grille' : 'Liste',
                'aria-pressed': String(hv.view === v),
                onclick: () => {
                  hv.view = v;
                  try {
                    localStorage.setItem(VIEW_KEY, v);
                  } catch {}
                  paint();
                },
              },
              icon(v)
            )
          )
        )
      );
    }
    if (actions) tools.append(...[actions].flat());
    return h('div', { class: 'drive-bar' }, trail, tools);
  }

  // --- Dossier patient (vignette ou ligne) ---
  function folder(p) {
    const open = () => go(p.key);
    if (hv.view === 'list')
      return item(
        'drow',
        open,
        icon('folder', 'c-folder'),
        h('span', { class: 'dname', dir: 'auto' }, p.name || '(sans nom)'),
        h('span', { class: 'dcol' }, p.birthDate || '—'),
        h('span', { class: 'dcol hide-sm' }, p.insurance || '—'),
        h('span', { class: 'dcol' }, countLabel(p.entries.length)),
        h('span', { class: 'dcol hide-sm' }, entryDate(p.entries[0])),
        folderMenu(p)
      );
    return item(
      'tile folder-tile',
      open,
      h('div', { class: 'tile-top' }, icon('folder', 'c-folder big'), folderMenu(p)),
      h('div', { class: 'tile-name', dir: 'auto' }, p.name || '(sans nom)'),
      h('div', { class: 'tile-sub' }, countLabel(p.entries.length)),
      h('div', { class: 'tile-sub' }, t('Dernière :') + ' ' + entryDate(p.entries[0]))
    );
  }

  // --- Fichier ordonnance (vignette ou ligne) ---
  function file(r, showPatient) {
    const open = () => go(keyOf(r), r.id);
    const meds = medsOf(r);
    const label = showPatient ? nameOf(r) || t('(sans nom)') : hv.view === 'list' ? fileName(r) : entryDate(r);
    if (hv.view === 'list' && !showPatient)
      return item(
        'drow',
        open,
        icon('file', 'c-file'),
        h('span', { class: 'dname' }, label, r.data.toPrint ? todoTag() : null),
        h('span', { class: 'dcol hide-sm' }, r.data.presetName || 'Ordonnance vierge'),
        h('span', { class: 'dcol wide', dir: 'auto' }, meds.length ? medText(meds[0]) + (meds.length > 1 ? `  +${meds.length - 1}` : '') : '—'),
        h('span', { class: 'dcol hide-sm' }, r.data.toPrint ? '—' : fmtDateTime(r.data.printedAt || r.data.at)),
        fileMenu(r)
      );
    return item(
      'tile file-tile',
      open,
      thumbnail(r),
      h('div', { class: 'tile-row' }, icon('file', 'c-file'), h('div', { class: 'tile-name', dir: 'auto' }, label), fileMenu(r)),
      h('div', { class: 'tile-sub' }, showPatient ? entryDate(r) : r.data.presetName || 'Ordonnance vierge'),
      r.data.toPrint ? todoTag() : null
    );
  }

  const listHead = (cols) => h('div', { class: 'drow head' }, h('span', { class: 'ico' }), cols.map(([l, c]) => h('span', { class: c }, l)), h('span', { class: 'menu-space' }));

  // --- Ordonnances enregistrées, à imprimer (souvent par le secrétariat, depuis un autre ordinateur) ---
  function waitingPanel() {
    const list = waiting();
    if (!list.length) return null;
    const row = (r) => {
      const meds = medsOf(r);
      return item(
        'todo-row',
        () => go(keyOf(r), r.id),
        h('div', { class: 'todo-main' },
          h('b', { dir: 'auto' }, nameOf(r) || t('(sans nom)')),
          h('span', { class: 'todo-sub', dir: 'auto' }, [t('Enregistrée le') + ' ' + fmtDateTime(r.data.at), meds.map((m) => m.drug).filter(Boolean).join(', ')].filter(Boolean).join(' · '))
        ),
        h('button', { type: 'button', class: 'btn primary small', onclick: (e) => (e.stopPropagation(), printIt(r)) }, '🖨 Imprimer'),
        fileMenu(r)
      );
    };
    return h('section', { class: 'card todo' }, h('h3', null, t('À imprimer') + ' (' + list.length + ')'), list.map(row));
  }

  // --- 1. Racine : récents + dossiers patients ---
  function rootPage(all) {
    const search = h('input', { class: 'input search', type: 'search', dir: 'auto', placeholder: 'Rechercher un patient…', value: hv.q, oninput: () => ((hv.q = search.value), fillBody()) });
    const body = h('div');
    const fillBody = () => {
      let folders = hv.q.trim() ? searchPatients(hv.q) : all;
      if (hv.sort === 'name') folders = [...folders].sort((a, b) => (a.name || '￿').localeCompare(b.name || '￿', 'fr'));
      else if (hv.sort === 'old') folders = [...folders].sort((a, b) => a.last - b.last);
      const recent = hv.q.trim() || store.settings().showRecent === false ? [] : all.flatMap((p) => p.entries).sort((a, b) => b.data.at - a.data.at).slice(0, 6);
      body.replaceChildren(...[
        recent.length ? h('h3', { class: 'drive-h' }, 'Récents') : null,
        recent.length ? h('div', { class: 'tiles files' }, recent.map((r) => file(r, true))) : null,
        h('h3', { class: 'drive-h' }, 'Patients'),
        folders.length
          ? hv.view === 'list'
            ? h('div', { class: 'dlist' }, listHead([['Nom', 'dname'], ['Date de naissance', 'dcol'], ["L'assurance", 'dcol hide-sm'], ['Ordonnances', 'dcol'], ['Dernière', 'dcol hide-sm']]), folders.slice(0, 300).map(folder))
            : h('div', { class: 'tiles' }, folders.slice(0, 300).map(folder))
          : h('p', { class: 'empty' }, hv.q.trim() ? 'Aucun patient ne correspond.' : 'Les ordonnances enregistrées apparaîtront ici, rangées dans un dossier par patient.')
      ].filter(Boolean));
    };
    fillBody();
    return [bar([['Historique', null]], { search }), waitingPanel(), body];
  }

  // --- Notes du patient : datées, la plus récente en haut ; « importante » = épinglée en haut. ---
  function notesPanel(p) {
    const notes = notesFor(p);
    const pinned = notes.filter((n) => n.data.pinned);
    const text = h('textarea', { class: 'input note-input', rows: 2, dir: 'auto', placeholder: 'Ajouter une note (ex. HbA1c 7,2 %, allergie, rappel…)' });
    const important = h('input', { type: 'checkbox' });
    const add = async () => {
      const v = text.value.trim();
      if (!v) return toast('Écrivez la note d’abord.', 'error');
      await store.put('note', { ...noteKeyOf(p), text: v, pinned: important.checked, at: Date.now() });
      toast('Note ajoutée.');
      paint();
    };
    text.addEventListener('keydown', (e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && add());
    const editNote = async (n) => {
      const area = h('textarea', { class: 'input note-input', rows: 4, dir: 'auto', value: n.data.text });
      const ok = await dialog({ title: 'Modifier la note', body: area, buttons: [{ label: 'Annuler', value: null }, { label: 'Enregistrer', class: 'primary', value: () => (area.value.trim() ? true : undefined) }] });
      if (ok) (await store.put('note', { ...n.data, text: area.value.trim(), editedAt: Date.now() }, n.id), paint());
    };
    const row = (n) =>
      h(
        'div',
        { class: 'note-row' + (n.data.pinned ? ' pinned' : '') },
        h('div', { class: 'note-date' }, fmtDateTime(n.data.at)),
        h('div', { class: 'note-text', dir: 'auto' }, n.data.text),
        h(
          'div',
          { class: 'note-tools' },
          h('button', { type: 'button', class: 'icon' + (n.data.pinned ? ' on' : ''), title: n.data.pinned ? 'Retirer des notes importantes' : 'Marquer comme importante', onclick: async () => (await store.put('note', { ...n.data, pinned: !n.data.pinned }, n.id), paint()) }, '⚠'),
          h('button', { type: 'button', class: 'icon', title: 'Modifier', onclick: () => editNote(n) }, '✎'),
          h('button', { type: 'button', class: 'icon', title: 'Supprimer', onclick: async () => { if (await confirmBox('Supprimer la note', 'Supprimer définitivement cette note ?', 'Supprimer', true)) (await store.remove(n.id), paint()); } }, '✕')
        )
      );
    return h(
      'section',
      { class: 'card notes' },
      h('div', { class: 'notes-head' }, h('h3', null, 'Notes'), h('span', { class: 'hint' }, 'Jamais imprimées')),
      pinned.length ? h('div', { class: 'patient-alert' }, h('div', { class: 'patient-alert-title' }, '⚠ Note importante'), pinned.map((n) => h('div', { class: 'patient-alert-text', dir: 'auto' }, n.data.text))) : null,
      h('div', { class: 'note-new' }, text, h('div', { class: 'note-new-bar' }, h('label', { class: 'check' }, important, ' Importante (affichée pendant la saisie d’une ordonnance)'), h('button', { type: 'button', class: 'btn primary', onclick: add }, '＋ Ajouter la note'))),
      notes.length ? h('div', { class: 'note-list' }, notes.map(row)) : h('p', { class: 'hint' }, 'Aucune note pour ce patient.')
    );
  }

  // --- 2. Dossier d'un patient ---
  function folderPage(p) {
    let files = [...p.entries];
    if (hv.sort === 'old') files.sort((a, b) => sortDate(a) - sortDate(b));
    else files.sort((a, b) => sortDate(b) - sortDate(a) || b.data.at - a.data.at);
    return [
      bar([['Historique', () => go(null)], [p.name || t('(sans nom)'), null]], {
        actions: [
          h('button', { type: 'button', class: 'btn', onclick: () => downloadFolder(p), title: 'Toutes les ordonnances de ce patient, en PDF, dans un fichier ZIP' }, '⬇ Télécharger le dossier'),
          p.name ? h('button', { type: 'button', class: 'btn primary', onclick: () => newFor(p) }, '＋ Nouvelle ordonnance') : null,
        ].filter(Boolean),
      }),
      h('div', { class: 'folder-info' }, icon('folder', 'c-folder'), h('span', null, [p.birthDate && t('Né(e) le') + ' ' + p.birthDate, p.insurance, countLabel(p.entries.length)].filter(Boolean).join(' · '))),
      p.name ? notesPanel(p) : null,
      hv.view === 'list'
        ? h('div', { class: 'dlist' }, listHead([['Nom', 'dname'], ['Modèle', 'dcol hide-sm'], ['Médicaments', 'dcol wide'], ['Imprimée le', 'dcol hide-sm']]), files.map((r) => file(r, false)))
        : h('div', { class: 'tiles files' }, files.map((r) => file(r, false))),
    ];
  }

  // --- 3. Fichier ouvert : aperçu et actions ---
  function filePage(p, r) {
    const layout = store.previewLayout();
    const settings = store.settings();
    const { pages } = splitPages({ ...docOf(r), split: true }, layout);
    let pi = 0;
    const host = h('div', { class: 'preview-host' });
    const tabs = h('div', { class: 'page-tabs' });
    const show = () => {
      const { el } = renderPage(layout, settings, pages[pi], { scan: store.scan(), scanOpacity: settings.scanOpacity });
      host.replaceChildren(scaled(el, layout).el);
      tabs.replaceChildren(...(pages.length > 1 ? pages.map((_, i) => h('button', { type: 'button', class: 'chip' + (i === pi ? ' on' : ''), onclick: () => ((pi = i), show()) }, `Formulaire ${i + 1}/${pages.length}`)) : []));
    };
    show();
    const v = docOf(r).values;
    const fields = layout.fields.filter((f) => f.kind === 'text' && !f.from && !f.group && !['patientName', 'birthDate', 'date'].includes(f.id) && (v[f.id] || '').trim());
    const meds = medsOf(r);
    return [
      bar([['Historique', () => go(null)], [p.name || t('(sans nom)'), () => go(p.key)], [fileName(r), null]], {
        actions: [
          h('button', { type: 'button', class: 'btn', onclick: () => openEditor(r, false), title: 'Corriger cette ordonnance (même date) : elle est mise à jour, pas dupliquée' }, '✎ Modifier'),
          h('button', { type: 'button', class: 'btn', onclick: () => openEditor(r, true), title: 'Même ordonnance, datée d’aujourd’hui' }, '↻ Renouveler'),
          h('button', { type: 'button', class: 'btn', onclick: () => downloadOne(r), title: 'Copie de l’ordonnance avec le formulaire, en PDF' }, '⬇ Télécharger'),
          h('button', { type: 'button', class: 'btn primary', onclick: () => printIt(r), title: r.data.toPrint ? null : 'Imprimer exactement la même ordonnance' }, r.data.toPrint ? '🖨 Imprimer' : '🖨 Ré-imprimer'),
        ],
      }),
      h(
        'div',
        { class: 'ed-cols' },
        h(
          'div',
          null,
          h(
            'section',
            { class: 'card' },
            h('h3', null, 'Patient'),
            h('dl', { class: 'facts' }, [
              h('dt', null, 'Nom et prénom du patient'), h('dd', { dir: 'auto' }, r.data.patient || '—'),
              v.birthDate ? [h('dt', null, 'Date de naissance'), h('dd', null, v.birthDate)] : null,
              v.date ? [h('dt', null, 'Date'), h('dd', null, v.date)] : null,
              fields.map((f) => [h('dt', null, f.label), h('dd', { dir: 'auto' }, v[f.id])]),
              DURATIONS.map((d) => {
                const lines = [1, 2].map((n) => [v[d.id + n], v[`${d.id}${n}d`]].filter(Boolean).join(' ')).filter(Boolean);
                return lines.length ? [h('dt', null, d.label), h('dd', { dir: 'auto' }, lines.join(' '))] : null;
              }),
            ])
          ),
          h(
            'section',
            { class: 'card' },
            h('h3', null, 'Médicaments, traitements et examens prescrits'),
            meds.length ? h('ol', { class: 'hlist' }, meds.map((m) => h('li', { dir: 'auto' }, m.ns ? h('i', { class: 'ns-tag' }, 'NS') : null, medText(m)))) : h('p', { class: 'hint' }, 'Aucun médicament')
          ),
          h(
            'p',
            { class: 'hint' },
            r.data.toPrint ? todoTag() : null,
            r.data.toPrint ? ' ' + t('Enregistrée le') + ' ' + fmtDateTime(r.data.at) : t('Imprimée le') + ' ' + fmtDateTime(r.data.printedAt || r.data.at),
            (r.data.editedAt ? ' · ' + t('modifiée le') + ' ' + fmtDateTime(r.data.editedAt) : '') + (r.data.presetName ? ' · ' + t('Modèle') + ' : ' + r.data.presetName : ''),
            ' · ',
            h('button', { type: 'button', class: 'link danger-text', onclick: () => delEntry(r) }, 'Supprimer de l’historique')
          )
        ),
        h('div', { class: 'ed-preview' }, h('div', { class: 'preview-sticky' }, tabs, host))
      ),
    ];
  }

  function paint() {
    const all = patients();
    const owner = new Map(all.flatMap((p) => p.entries.map((r) => [r.id, p.key])));
    keyOf = (r) => owner.get(r.id) || null;
    const names = new Map(all.map((p) => [p.key, p.name]));
    nameOf = (r) => names.get(keyOf(r)) || r.data.patient;
    const p = hv.patient ? all.find((x) => x.key === hv.patient) : null;
    if (!p) Object.assign(hv, { patient: null, entry: null });
    const r = p && hv.entry ? p.entries.find((e) => e.id === hv.entry) : null;
    if (!r) hv.entry = null;
    root.replaceChildren(...(r ? filePage(p, r) : p ? folderPage(p) : rootPage(all)).flat().filter(Boolean));
    scrollTo(0, 0);
  }
  paint();
  root.repaint = paint;
  return root;
}

// ======================= Médicaments =======================
export function drugsView() {
  const root = h('div', { class: 'view' });
  const mine = h('div', { class: 'rows' });
  const results = h('div', { class: 'rows' });
  const infoLine = h('p', { class: 'hint' });
  const paintInfo = () => {
    const i = drugInfo();
    infoLine.textContent = t(i.count ? `${i.count.toLocaleString('fr-FR')} médicaments enregistrés au Liban — liste du ${i.updated.split('-').reverse().join('/')}. Source : ${i.source}.` : 'Liste non chargée.');
  };

  async function editMine(rec) {
    const d = rec?.data || { name: '', strength: '', form: '', bg: '', dose: '', freq: '', duration: '' };
    const inp = (k, ph) => h('input', { class: 'input', type: 'text', dir: 'auto', value: d[k] || '', placeholder: ph });
    const f = { name: inp('name', 'ex. Glucophage 850mg, comprimé'), dose: inp('dose', 'ex. 1 cp'), freq: inp('freq', 'ex. 2 fois par jour'), duration: inp('duration', 'ex. 3 mois') };
    const bg = h('select', { class: 'input' }, [['', '—'], ['B', 'B – Marque'], ['G', 'G – Générique']].map(([v, l]) => h('option', { value: v, selected: d.bg === v }, l)));
    const ok = await dialog({
      title: rec ? 'Modifier le médicament' : 'Ajouter à mes médicaments',
      body: [h('label', { class: 'field' }, h('span', null, 'Médicament (nom, dosage, forme)'), f.name), h('label', { class: 'field' }, h('span', null, 'Type'), bg), h('p', { class: 'hint' }, 'Posologie habituelle (remplie automatiquement quand vous choisissez ce médicament) :'), h('div', { class: 'grid' }, h('label', { class: 'field' }, h('span', null, 'Dose'), f.dose), h('label', { class: 'field' }, h('span', null, 'Fréquence'), f.freq), h('label', { class: 'field' }, h('span', null, 'Durée'), f.duration))],
      buttons: [{ label: 'Annuler', value: null }, { label: 'Enregistrer', class: 'primary', value: () => {
        const name = f.name.value.trim();
        if (!name) return undefined;
        if (store.findMyDrug(name, rec?.id)) return toast('Ce médicament est déjà dans « Mes médicaments ».', 'error'), undefined;
        return true;
      } }],
    });
    if (!ok) return;
    await store.put('mydrug', { name: f.name.value.trim(), strength: rec ? d.strength : '', form: rec ? d.form : '', bg: bg.value, dose: f.dose.value.trim(), freq: f.freq.value.trim(), duration: f.duration.value.trim() }, rec?.id);
    paintMine();
  }

  function paintMine() {
    const items = store.all('mydrug').sort((a, b) => a.data.name.localeCompare(b.data.name));
    mine.replaceChildren(
      ...items.map((r) =>
        h('div', { class: 'row' },
          h('div', { class: 'grow' }, h('div', { class: 'row-title', dir: 'auto' }, r.data.name, ' ', bgBadge(r.data.bg)), h('div', { class: 'row-sub', dir: 'auto' }, [r.data.dose, r.data.freq, r.data.duration].filter(Boolean).join(' – ') || 'Sans posologie habituelle')),
          h('button', { type: 'button', class: 'btn small', onclick: () => editMine(r) }, 'Modifier'),
          h('button', { type: 'button', class: 'icon', title: 'Supprimer', onclick: async () => { if (await confirmBox('Supprimer', `Retirer « ${r.data.name} » de vos médicaments ?`, 'Supprimer', true)) (await store.remove(r.id), paintMine()); } }, '✕')
        )
      )
    );
    if (!items.length) mine.append(h('p', { class: 'empty' }, 'Votre liste est vide. Ajoutez vos médicaments fréquents ici, ou avec le bouton ★ sur une ligne d’ordonnance.'));
  }

  const q = h('input', { class: 'input search', type: 'search', placeholder: 'Vérifier un médicament dans la liste du Ministère…', oninput: () => {
    results.replaceChildren(...drugSearch(q.value, 40).filter((d) => !d.mine).map((d) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'row-title' }, d.name, ' ', d.strength, d.form ? ' – ' + d.form : '', ' ', bgBadge(d.bg)), h('div', { class: 'row-sub' }, d.ingredients)))));
  } });

  paintMine();
  paintInfo();
  root.append(
    h('section', { class: 'card' }, h('div', { class: 'toolbar' }, h('h2', null, 'Mes médicaments'), h('button', { type: 'button', class: 'btn primary', onclick: () => editMine(null) }, '＋ Ajouter')), h('p', { class: 'hint' }, 'Proposés en premier (★) pendant la saisie, avec leur posologie habituelle.'), mine),
    h('section', { class: 'card' }, h('div', { class: 'toolbar' }, h('h2', null, 'Liste du Ministère de la Santé')), infoLine, q, results)
  );
  root.repaint = paintMine;
  return root;
}

// ======================= Réglages =======================
export function settingsView(nav) {
  const root = h('div', { class: 'view narrow settings' });
  let styleKey = 'med.drug';
  const paint = () => {
    const s = store.settings();
    const set = (patch) => store.saveSettings(patch).then(paint);
    const radio = (value, title, text) =>
      h('label', { class: 'option' + (s.printerType === value ? ' on' : '') }, h('input', { type: 'radio', name: 'ptype', checked: s.printerType === value, onchange: () => set({ printerType: value }) }), h('div', null, h('b', null, title), h('div', { class: 'hint' }, text)));
    const numInput = (key, min, max, step) => {
      const i = h('input', { class: 'input', type: 'number', inputmode: 'decimal', min, max, step, value: s[key], onchange: () => { const v = parseFloat(i.value); if (v >= min && v <= max) set({ [key]: v }); else i.value = s[key]; } });
      return i;
    };
    const font = h('select', { class: 'input', onchange: () => set({ fontFamily: font.value }) }, FONT_CHOICES.map(([v, l]) => h('option', { value: v, selected: s.fontFamily === v }, l)));
    // Une ligne de réglage : nom à gauche, contrôle à droite, tous alignés sur la même colonne.
    const setting = (label, control) => h('label', { class: 'setting' }, h('span', null, label), control);
    const toggle = (checked, onchange) => h('input', { type: 'checkbox', class: 'switch', checked, onchange });
    // Mise en forme permanente d'une case.
    const targets = styleTargets(store.layout());
    const look = targets.find((x) => x.key === styleKey) || targets[0];
    const saved = (key) => ({
      get: () => store.settings().styles?.[key] || null,
      put: (v) => {
        const styles = { ...store.settings().styles };
        if (v) styles[key] = v;
        else delete styles[key];
        store.saveSettings({ styles }).then(paintLooks);
        paintLooks();
      },
    });
    const bar = styleBar();
    bar.show({
      label: look.label,
      base: { ...resolveStyle({ ...s, styles: null }, look.key, null, look.size), a: look.align },
      ...saved(look.key),
      line: look.line ? saved('med.line') : null,
    });
    const lookSel = h('select', { class: 'input', onchange: () => ((styleKey = lookSel.value), paint()) }, targets.map((x) => h('option', { value: x.key, selected: x.key === look.key }, x.label)));
    const looksInfo = h('p', { class: 'hint looks' });
    const paintLooks = () => {
      const names = [...targets, { key: 'med.line', label: 'Position des lignes de médicaments' }].filter((x) => store.settings().styles?.[x.key]).map((x) => t(x.label));
      looksInfo.textContent = names.length ? t('Cases modifiées :') + ' ' + names.join(', ') : t('Aucune case modifiée : tout suit la police, la taille et le gras choisis plus haut.');
    };
    paintLooks();
    const includeHistory = toggle(false, null);
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
      const f = file.files[0];
      if (!f) return;
      try {
        const json = JSON.parse(await f.text());
        if (!(await confirmBox('Restaurer la sauvegarde', `Restaurer ${json.records?.length ?? 0} éléments de la sauvegarde du ${(json.exportedAt || '').slice(0, 10)} ? Les éléments identiques existants seront remplacés ; rien d'autre n'est supprimé.`, 'Restaurer'))) return;
        const n = await store.importData(json);
        toast(`${n} éléments restaurés.`);
        paint();
      } catch (e) {
        toast(e instanceof store.AppError ? e.message : 'Fichier illisible.', 'error');
      }
      file.value = '';
    } });

    root.replaceChildren(
      h('section', { class: 'card' },
        h('h2', null, 'Imprimante'),
        radio('impact', 'Matricielle (à impact)', 'Marque tous les feuillets carbone en un seul passage : une seule impression sur la liasse complète.'),
        radio('inkjet', 'Jet d’encre ou laser', 'N’imprime que la feuille du dessus : séparez les feuillets et imprimez l’ordonnance une fois par feuillet.'),
        s.printerType === 'inkjet' ? setting('Nombre d’exemplaires par ordonnance (blanc, rose, jaune)', h('select', { class: 'input', onchange: (e) => set({ copies: +e.target.value }) }, [1, 2, 3].map((n) => h('option', { value: n, selected: s.copies === n }, n)))) : null,
        setting('Après l’impression', h('select', { class: 'input', onchange: (e) => set({ afterPrint: e.target.value }) }, [['ask', 'Toujours demander s’il faut enregistrer'], ['save', 'Toujours enregistrer dans l’historique']].map(([v, l]) => h('option', { value: v, selected: (s.afterPrint || 'ask') === v }, l)))),
        setting('Police', font),
        setting('Taille du texte (pt)', numInput('fontSize', 7, 14, 0.5)),
        setting('Taille minimale si le texte est long (pt)', numInput('minFontSize', 5, 14, 0.5)),
        setting('Texte en gras (plus lisible sur les copies rose et jaune)', toggle(!!s.bold, (e) => set({ bold: e.target.checked }))),
        h('div', { class: 'note info' }, 'Dans la fenêtre d’impression du navigateur : Marges « Aucune », Échelle « 100 % », et décochez « En-têtes et pieds de page ». À régler une seule fois.')
      ),
      h('section', { class: 'card' },
        h('h2', null, 'Mise en forme par case'),
        h('p', { class: 'hint' }, 'S’applique à toutes les ordonnances. Pour une seule ordonnance ou un modèle, utilisez la barre pendant la saisie.'),
        setting('Case', lookSel),
        h('div', { class: 'setting' }, h('span', null, 'Style'), bar.el),
        looksInfo
      ),
      h('section', { class: 'card' }, h('h2', null, 'Historique'), setting('Afficher les ordonnances récentes', toggle(s.showRecent !== false, (e) => set({ showRecent: e.target.checked })))),
      h('section', { class: 'card' }, h('h2', null, 'Calibration du formulaire'), h('p', { class: 'hint' }, 'Dimensions de la page, scan de fond, position de chaque champ et test d’alignement.'), h('button', { type: 'button', class: 'btn primary big', onclick: () => nav.go('calibration') }, 'Ouvrir la calibration')),
      h('section', { class: 'card' },
        h('h2', null, 'Sécurité'),
        setting('Verrouillage automatique après inactivité (minutes)', numInput('autoLockMin', 1, 120, 1)),
        h('button', { type: 'button', class: 'btn', onclick: async () => {
          const f = ['Mot de passe actuel', 'Nouveau mot de passe (10 caractères minimum)', 'Confirmer le nouveau mot de passe'].map(() => h('input', { class: 'input', type: 'password', autocomplete: 'new-password' }));
          const labels = ['Mot de passe actuel', 'Nouveau mot de passe (10 caractères minimum)', 'Confirmer le nouveau mot de passe'];
          const ok = await dialog({ title: 'Changer le mot de passe', body: [f.map((i, k) => h('label', { class: 'field' }, h('span', null, labels[k]), i)), h('p', { class: 'hint' }, 'Les autres appareils devront se reconnecter avec le nouveau mot de passe.')], buttons: [{ label: 'Annuler', value: null }, { label: 'Changer', class: 'primary', value: () => (f[1].value === f[2].value ? true : (toast('Les deux nouveaux mots de passe ne sont pas identiques.', 'error'), undefined)) }] });
          if (!ok) return;
          try { await store.changePassword(f[0].value, f[1].value); toast('Mot de passe changé.'); } catch (e) { toast(e instanceof store.AppError ? e.message : 'Erreur : ' + e.message, 'error'); }
        } }, 'Changer le mot de passe'),
        store.recoveryState() === 'missing' ? h('p', { class: 'hint' }, '⚠ Mot de passe oublié : la récupération par e-mail n’est pas encore activée sur le serveur.') : null
      ),
      h('section', { class: 'card' },
        h('h2', null, 'Sauvegarde'),
        h('p', { class: 'hint' }, 'Un seul fichier contenant tous vos modèles, dossiers, médicaments personnels, réglages et positions des champs.'),
        setting('Inclure l’historique des ordonnances (données de patients)', includeHistory),
        h('div', { class: 'note warn' }, 'Le fichier de sauvegarde n’est pas chiffré : conservez-le en lieu sûr, surtout s’il contient l’historique.'),
        h('div', { class: 'toolbar' },
          h('button', { type: 'button', class: 'btn primary', onclick: () => download(`ordonnance-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(store.exportData(includeHistory.checked))) }, '⬇ Exporter la sauvegarde'),
          h('button', { type: 'button', class: 'btn', onclick: () => file.click() }, '⬆ Restaurer une sauvegarde…'),
          file
        )
      )
    );
  };
  paint();
  return root;
}

// ======================= Calibration =======================
function readScan(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 2000 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => reject(new store.AppError('Image illisible. Utilisez un scan au format JPG ou PNG.'));
    img.src = URL.createObjectURL(file);
  });
}

export function calibrationView(nav) {
  let layout = store.layout();
  let selected = null;
  let dirty = false;
  let step = 0.5;
  const round = (v) => Math.round(v * 10) / 10;
  const root = h('div', { class: 'view calib' });
  const host = h('div', { class: 'preview-host' });
  const panel = h('div', { class: 'calib-panel' });
  let sc;

  const field = () => layout.fields.find((f) => f.id === selected);
  const changed = () => ((dirty = true), paintPreview());

  // Affichage de la calibration : les positions de référence (mesurées sur une vraie ordonnance)
  // tombent exactement sur le formulaire dessiné ; seul l'écart à cette référence se voit.
  const formPos = new Map(FORM_LAYOUT.fields.map((f) => [f.id, f]));
  const shown = (f) => {
    const home = formPos.get(f.id);
    const ref = PRINT_POSITIONS[f.id];
    const odx = (layout.offset.dx || 0) - REF_OFFSET.dx;
    const ody = (layout.offset.dy || 0) - REF_OFFSET.dy;
    if (home && ref) return { x: round(home.x + f.x - ref[0] + odx), y: round(home.y + f.y - ref[1] + ody) };
    return { x: round(f.x + odx), y: round(f.y + ody) };
  };
  const displayLayout = () => ({
    ...layout,
    offset: { dx: 0, dy: 0 },
    fields: layout.fields.map((f) => ({ ...f, ...shown(f) })),
  });

  function paintPreview() {
    const s = store.settings();
    const { el } = renderPage(displayLayout(), s, { values: {}, meds: [] }, {
      scan: store.scan(),
      scanOpacity: s.scanOpacity,
      sample: true,
      onField: (box, shownField) => {
        const f = layout.fields.find((x) => x.id === shownField.id);
        box.classList.add('editable');
        if (f.id === selected) box.classList.add('selected');
        const handle = h('b', { class: 'resize' });
        box.append(handle);
        box.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          const resizing = e.target === handle;
          const start = { x: e.clientX, y: e.clientY, fx: f.x, fy: f.y, fw: f.w };
          const k = sc.pxPerMm();
          box.setPointerCapture(e.pointerId);
          let moved = false;
          const move = (ev) => {
            const dx = (ev.clientX - start.x) / k;
            const dy = (ev.clientY - start.y) / k;
            if (Math.abs(dx) + Math.abs(dy) > 0.3) moved = true;
            if (resizing) { f.w = Math.max(2, round(Math.round((start.fw + dx) * 2) / 2)); box.style.width = f.w + 'mm'; }
            else { f.x = round(Math.round((start.fx + dx) * 2) / 2); f.y = round(Math.round((start.fy + dy) * 2) / 2); const p = shown(f); box.style.left = p.x + 'mm'; box.style.top = p.y + 'mm'; }
          };
          const up = () => {
            box.removeEventListener('pointermove', move);
            box.removeEventListener('pointerup', up);
            selected = f.id;
            if (moved) dirty = true;
            paintPreview();
            paintPanel();
          };
          box.addEventListener('pointermove', move);
          box.addEventListener('pointerup', up);
        });
      },
    });
    el.classList.add('calibrating');
    if (!store.scan()) el.classList.add('no-scan');
    sc = scaled(el, layout);
    host.replaceChildren(sc.el);
  }

  function paintPanel() {
    const s = store.settings();
    const num = (obj, key, opts = {}) => {
      const i = h('input', { class: 'input num', type: 'number', step: opts.step || 0.5, value: obj[key], onchange: () => { const v = parseFloat(i.value); if (!isNaN(v) && v >= (opts.min ?? -500)) { obj[key] = round(v); changed(); } else i.value = obj[key]; } });
      return h('label', { class: 'field' }, h('span', null, opts.label || key), i);
    };
    const nudge = (dx, dy) => { layout.offset.dx = round((layout.offset.dx || 0) + dx * step); layout.offset.dy = round((layout.offset.dy || 0) + dy * step); changed(); paintPanel(); };
    const scanFile = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
      if (!scanFile.files[0]) return;
      try { await store.put('scan', { image: await readScan(scanFile.files[0]) }, 'scan'); toast('Scan enregistré.'); paintPreview(); paintPanel(); } catch (e) { toast(e.message, 'error'); }
    } });
    const f = field();
    const sel = h('select', { class: 'input', onchange: () => ((selected = sel.value || null), paintPreview(), paintPanel()) }, h('option', { value: '' }, 'Choisir ou cliquer un champ'), layout.fields.filter((x) => !x.legacy).map((x) => h('option', { value: x.id, selected: x.id === selected }, x.label + (x.on === false ? ' (masqué)' : ''))));

    panel.replaceChildren(
      h('section', { class: 'card' }, h('h3', null, '1. Dimensions du formulaire (mm)'), h('p', { class: 'hint' }, 'Mesurez le formulaire à la règle, bord à bord.'), h('div', { class: 'grid two' }, num(layout.page, 'w', { label: 'Largeur', min: 50, step: 1 }), num(layout.page, 'h', { label: 'Hauteur', min: 50, step: 1 }))),
      h('section', { class: 'card' },
        h('h3', null, '2. Scan du formulaire (fond de l’aperçu)'),
        h('p', { class: 'hint' }, 'Image JPG/PNG recadrée exactement aux bords du papier. Elle sert de repère à l’écran et n’est jamais imprimée.'),
        h('div', { class: 'toolbar' }, h('button', { type: 'button', class: 'btn', onclick: () => scanFile.click() }, 'Remplacer le scan…'), store.hasCustomScan() ? h('button', { type: 'button', class: 'btn', onclick: async () => { await store.remove('scan'); paintPreview(); paintPanel(); } }, 'Revenir au scan d’origine') : null, scanFile),
        true ? h('label', { class: 'field' }, h('span', null, 'Opacité du fond'), h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: s.scanOpacity, onchange: async (e) => { await store.saveSettings({ scanOpacity: +e.target.value }); paintPreview(); } })) : null
      ),
      h('section', { class: 'card' },
        h('h3', null, '3. Décalage global de l’imprimante'),
        h('p', { class: 'hint' }, 'Si tout le texte est décalé à l’impression, déplacez l’ensemble.'),
        h('div', { class: 'nudge' },
          h('button', { type: 'button', class: 'btn', onclick: () => nudge(0, -1), title: 'Vers le haut' }, '↑'),
          h('div', null, h('button', { type: 'button', class: 'btn', onclick: () => nudge(-1, 0), title: 'Vers la gauche' }, '←'), h('span', { class: 'nudge-val' }, `${round((layout.offset.dx || 0) - REF_OFFSET.dx)} ; ${round((layout.offset.dy || 0) - REF_OFFSET.dy)} mm`), h('button', { type: 'button', class: 'btn', onclick: () => nudge(1, 0), title: 'Vers la droite' }, '→')),
          h('button', { type: 'button', class: 'btn', onclick: () => nudge(0, 1), title: 'Vers le bas' }, '↓')
        ),
        h('label', { class: 'field inline' }, h('span', null, 'Pas'), h('select', { class: 'input num', onchange: (e) => (step = +e.target.value) }, [0.1, 0.5, 1, 5].map((v) => h('option', { value: v, selected: v === step }, v + ' mm')))),
        // Réglage automatique : la croix du test est prévue à 10 mm du bord gauche et du haut.
        (() => {
          const mx = h('input', { class: 'input num', type: 'number', step: 0.5, min: 0, placeholder: '10' });
          const my = h('input', { class: 'input num', type: 'number', step: 0.5, min: 0, placeholder: '10' });
          return h('div', { class: 'measure' },
            h('p', { class: 'hint' }, 'Ou réglage automatique : sur le test imprimé, mesurez à la règle le centre de la croix en haut à gauche.'),
            h('div', { class: 'grid two' },
              h('label', { class: 'field' }, h('span', null, 'Distance au bord gauche (mm)'), mx),
              h('label', { class: 'field' }, h('span', null, 'Distance au bord du haut (mm)'), my)),
            h('button', { type: 'button', class: 'btn', onclick: () => {
              const x = parseFloat(mx.value), y = parseFloat(my.value);
              if (isNaN(x) && isNaN(y)) return toast('Entrez au moins une mesure.', 'error');
              if (!isNaN(x)) layout.offset.dx = round((layout.offset.dx || 0) + (10 - x));
              if (!isNaN(y)) layout.offset.dy = round((layout.offset.dy || 0) + (10 - y));
              changed(); paintPanel();
              toast('Décalage corrigé. Enregistrez, puis imprimez un nouveau test pour vérifier.');
            } }, 'Corriger le décalage'));
        })()
      ),
      h('section', { class: 'card' },
        h('h3', null, '4. Position de chaque champ'),
        h('p', { class: 'hint' }, 'Faites glisser un champ sur l’aperçu (poignée à droite pour la largeur), ou saisissez ses valeurs. Le bas de la case = la ligne d’écriture.'),
        sel,
        f ? [
          h('label', { class: 'field' }, h('span', null, 'Libellé'), h('input', { class: 'input', type: 'text', value: f.label, onchange: (e) => ((f.label = e.target.value.trim() || f.label), changed(), paintPanel()) })),
          h('div', { class: 'grid two' }, num(f, 'x', { label: 'X – depuis la gauche (mm)' }), num(f, 'y', { label: 'Y – depuis le haut (mm)' }), num(f, 'w', { label: 'Largeur (mm)', min: 2 }), num(f, 'h', { label: 'Hauteur (mm)', min: 2 }), num(f, 'size', { label: 'Taille texte (pt, 0 = standard)', min: 0 }),
            h('label', { class: 'field' }, h('span', null, 'Alignement'), h('select', { class: 'input', onchange: (e) => ((f.align = e.target.value), changed()) }, [['left', 'Gauche'], ['center', 'Centre'], ['right', 'Droite']].map(([v, l]) => h('option', { value: v, selected: f.align === v }, l))))),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.on !== false, onchange: (e) => ((f.on = e.target.checked), changed(), paintPanel()) }), ' Champ utilisé (décochez pour le masquer)'),
          f.kind !== 'ns' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!f.wrap, onchange: (e) => ((f.wrap = e.target.checked), changed()) }), ' Texte sur plusieurs lignes si la case est assez haute') : null,
          f.custom ? h('button', { type: 'button', class: 'btn small danger', onclick: () => { layout.fields = layout.fields.filter((x) => x !== f); selected = null; changed(); paintPanel(); } }, 'Supprimer ce champ') : null,
        ] : null,
        h('div', { class: 'toolbar' },
          h('button', { type: 'button', class: 'btn small', onclick: async () => {
            const label = await promptBox('Nouveau champ', 'Libellé du champ');
            if (!label) return;
            const id = 'custom-' + Date.now().toString(36);
            layout.fields.push({ id, label, kind: 'text', x: 20, y: 20, w: 50, h: 6, size: 0, align: 'left', on: true, custom: true });
            selected = id; changed(); paintPanel();
          } }, '＋ Ajouter un champ'),
          h('button', { type: 'button', class: 'btn small', onclick: async () => { if (await confirmBox('Réinitialiser', 'Remettre tous les champs et dimensions aux valeurs de départ ?', 'Réinitialiser', true)) { layout = structuredClone(DEFAULT_LAYOUT); selected = null; changed(); paintPanel(); } } }, 'Réinitialiser')
        )
      )
    );
  }

  root.confirmLeave = async () => !dirty || !!(await confirmBox('Modifications non enregistrées', 'Quitter sans enregistrer la calibration ?', 'Quitter', true));
  const save = async () => { await store.saveLayout(layout); dirty = false; toast('Calibration enregistrée.'); };
  root.addEventListener('keydown', (e) => {
    const f = field();
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!f || !d || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    e.preventDefault();
    f.x = round(f.x + d[0] * step);
    f.y = round(f.y + d[1] * step);
    changed();
    paintPanel();
  });
  root.tabIndex = -1;

  root.append(
    h('div', { class: 'ed-head' },
      h('button', { type: 'button', class: 'btn', onclick: async () => { if (await root.confirmLeave()) nav.go('settings'); } }, '← Réglages'),
      h('h2', { class: 'ed-title' }, 'Calibration'),
      h('div', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn', onclick: () => printPages(layout, store.settings(), [{ values: {}, meds: [] }], { test: true }), title: 'Sur papier ordinaire, avec des repères : superposez la feuille à un vrai formulaire devant une fenêtre.' }, '🖨 Imprimer un test (papier ordinaire)'),
      h('button', { type: 'button', class: 'btn primary big', onclick: save }, 'Enregistrer')
    ),
    h('div', { class: 'ed-cols' }, panel, h('div', { class: 'ed-preview' }, h('div', { class: 'preview-sticky' }, host, h('p', { class: 'hint' }, 'Les cases en pointillés montrent où le texte sera imprimé. Flèches du clavier : déplacer le champ sélectionné.'))))
  );
  paintPreview();
  paintPanel();
  return root;
}
