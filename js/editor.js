// Écran de saisie d'une ordonnance (ou d'un modèle) avec aperçu en direct.
import { h, today, dateMask, toast, confirmBox, promptBox, dialog, suggest } from './util.js';
import { searchPatients, entryDate, patientFor, importantNotes } from './patients.js';
import { t } from './i18n.js';
import * as store from './store.js';
import { renderPage, scaled, splitPages, printPages, medText, isRtl } from './form.js';
import { autocomplete, drugLabel, bgBadge } from './drugs.js';
import { styleBar, styleTargets, resolveStyle } from './style.js';
import { PATIENT_FIELDS, QUICK_FIELDS, DURATIONS, DURATION_DATES } from './defaults.js';

export const emptyMed = () => ({ drug: '', dose: '', freq: '', duration: '', ns: false, bg: '' });
export const emptyDoc = () => ({ values: {}, meds: [emptyMed()], split: false });
const clone = (x) => structuredClone(x);

// Prépare une ordonnance à partir d'un modèle : la date du jour est remplie automatiquement.
export function docFromPreset(preset) {
  const doc = preset ? clone(preset.data.doc) : emptyDoc();
  doc.values = { ...doc.values, date: today() };
  doc.meds = (doc.meds || []).filter((m) => medText(m));
  doc.meds.push(emptyMed());
  return doc;
}

const cleanDoc = (doc, stripPatient) => {
  const d = clone(doc);
  d.meds = d.meds.filter((m) => medText(m));
  for (const k of stripPatient ? PATIENT_FIELDS : ['date']) delete d.values[k];
  for (const k of Object.keys(d.values)) if (!d.values[k]) delete d.values[k];
  return d;
};

export function folderSelect(value) {
  const sel = h('select', { class: 'input' }, h('option', { value: '' }, '— Sans dossier —'));
  for (const f of store.all('folder').sort((a, b) => a.data.name.localeCompare(b.data.name)))
    sel.append(h('option', { value: f.id, selected: f.id === value }, f.data.name));
  return sel;
}

// opts: { mode: 'ordonnance' | 'preset', doc, preset (enregistrement ou null), title, onBack() }
export function createEditor(opts) {
  const { mode } = opts;
  const doc = opts.doc;
  let preset = opts.preset || null;
  let pageIndex = 0;
  let dirty = false;
  const meta = { name: preset?.data.name || '', folderId: preset?.data.folderId || '', favorite: !!preset?.data.favorite };

  const previewHost = h('div', { class: 'preview-host' });
  const pageTabs = h('div', { class: 'page-tabs' });
  const warnings = h('div', { class: 'warnings' });
  const medRows = h('div', { class: 'meds' });

  function refresh() {
    const layout = store.previewLayout(); // affichage : positions du formulaire, sans calibration
    const settings = store.settings();
    const { pages, count, per } = splitPages(doc, layout);
    pageIndex = Math.min(pageIndex, pages.length - 1);
    const overflowLabels = new Set();
    pages.forEach((p) => renderPage(layout, settings, p).overflows.forEach((f) => overflowLabels.add(f.label)));
    const { el } = renderPage(layout, settings, pages[pageIndex], { scan: store.scan(), scanOpacity: settings.scanOpacity });
    if (!store.scan()) el.classList.add('no-scan');
    previewHost.replaceChildren(scaled(el, layout).el);

    pageTabs.replaceChildren(
      ...(pages.length > 1
        ? pages.map((_, i) =>
            h('button', { type: 'button', class: 'chip' + (i === pageIndex ? ' on' : ''), onclick: () => ((pageIndex = i), refresh()) }, `Formulaire ${i + 1}/${pages.length}`)
          )
        : [])
    );

    warnings.replaceChildren();
    if (count > per) {
      const n = pages.length;
      if (doc.split)
        warnings.append(h('div', { class: 'note info' }, `${count} médicaments : l'ordonnance sera imprimée sur ${n} formulaires (${per} lignes par formulaire).`));
      else
        warnings.append(
          h(
            'div',
            { class: 'note warn' },
            h('div', null, `Attention : ${count} médicaments, mais le formulaire n'a que ${per} lignes.`),
            h('button', { type: 'button', class: 'btn small', onclick: () => ((doc.split = true), (dirty = true), refresh()) }, `Répartir sur ${n} formulaires`)
          )
        );
    }
    if (overflowLabels.size)
      warnings.append(h('div', { class: 'note warn' }, 'Texte trop long pour la case (il débordera) : ' + [...overflowLabels].join(', ') + '. Raccourcissez le texte.'));
  }

  // Notes importantes du patient (allergies…), affichées pendant la saisie. Jamais imprimées.
  const alertBox = h('div', { class: 'patient-alert', hidden: true, role: 'status' });
  let alertSig = '';
  function paintAlert() {
    if (mode !== 'ordonnance') return;
    const p = patientFor(doc.values.patientName, doc.values.birthDate);
    const notes = p ? importantNotes(p) : [];
    const sig = notes.map((n) => n.id + n.data.text).join('|');
    if (sig === alertSig) return;
    alertSig = sig;
    alertBox.hidden = !notes.length;
    alertBox.replaceChildren(
      h('div', { class: 'patient-alert-title' }, '⚠ Note importante'),
      ...notes.map((n) => h('div', { class: 'patient-alert-text', dir: 'auto' }, n.data.text))
    );
  }
  const touch = () => ((dirty = true), refresh(), paintAlert());

  // ----- Mise en forme : la barre agit sur la case où se trouve le curseur -----
  const bar = styleBar({ hint: 'Cliquez dans une case pour la mettre en forme' });
  const looks = styleTargets(store.layout());
  // owner() : l'objet qui porte les styles (l'ordonnance, ou la ligne de médicament) ; name : sa clé dans cet objet.
  function styled(input, key, owner, name) {
    const read = (n) => owner.styles?.[n] || null;
    const own = () => read(name);
    const write = (n, s) => {
      const all = { ...owner.styles };
      if (s) all[n] = s;
      else delete all[n];
      if (Object.keys(all).length) owner.styles = all;
      else delete owner.styles;
      paint();
      touch();
    };
    const paint = () => {
      const s = own() || {};
      input.style.fontWeight = s.b == null ? '' : s.b ? '700' : '400';
      input.style.textDecoration = s.u ? 'underline' : '';
      input.style.fontFamily = s.font || '';
      input.style.textAlign = s.a || '';
    };
    const look = looks.find((x) => x.key === key);
    if (!look) return;
    input.classList.add('can-style');
    input.addEventListener('focus', () =>
      bar.show({
        label: look.label,
        base: {
          ...resolveStyle(store.settings(), key, null, look.size),
          // Position de départ : celle des Réglages, sinon celle de la case (texte arabe : bord opposé).
          get a() {
            const set = store.settings().styles?.[look.line ? 'med.line' : key]?.a;
            const rtl = isRtl(look.line ? medText(owner) : input.value);
            return !look.align || set || look.align === 'center' ? look.align && (set || 'center') : (look.align === 'right') !== rtl ? 'right' : 'left';
          },
        },
        line: look.line ? { get: () => read('line'), put: (s) => write('line', s) } : null,
        get: own,
        put: (s) => write(name, s),
      })
    );
    // Raccourcis habituels : Ctrl/⌘ + B et Ctrl/⌘ + U.
    input.addEventListener('keydown', (e) => {
      const k = { b: 'b', u: 'u' }[e.key.toLowerCase()];
      if (k && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) e.preventDefault(), bar.toggle(k);
    });
    paint();
  }

  // ----- Champs -----
  const inputs = {};
  const isDate = (id) => id === 'birthDate' || id === 'date' || DURATION_DATES.includes(id);
  function textInput(f, extra) {
    const input = h('input', {
      class: 'input',
      type: 'text',
      dir: 'auto',
      value: doc.values[f.id] || '',
      autocomplete: 'off',
      placeholder: isDate(f.id) ? 'jj/mm/aaaa' : '',
      inputMode: isDate(f.id) ? 'numeric' : undefined,
      oninput: () => ((doc.values[f.id] = input.value), touch()),
      ...extra,
    });
    inputs[f.id] = input;
    if (isDate(f.id)) dateMask(input);
    styled(input, f.id, doc, f.id);
    return input;
  }
  // Une durée : deux lignes « mot + date », comme les cases du formulaire. Dans un modèle : les mots seulement.
  function durationInput(d, fields) {
    const row = (n) => {
      const word = fields.find((f) => f.id === d.id + n);
      const date = mode !== 'preset' && fields.find((f) => f.id === `${d.id}${n}d`);
      return h('div', { class: 'dur-row' }, word && textInput(word, { placeholder: n === 1 ? 'ex. de' : 'ex. à', 'aria-label': word.label }), date && textInput(date, { 'aria-label': date.label }));
    };
    return h('div', { class: 'field duration', role: 'group', 'aria-label': d.label }, h('span', null, d.label), row(1), row(2));
  }
  function valueInput(f) {
    const input = textInput(f);
    let control = input;
    if (f.id === 'patientName' && mode === 'ordonnance') {
      // Patients déjà vus : compléter le nom, la date de naissance et l'assurance.
      control = h('div', { class: 'ac-wrap' }, input);
      suggest(
        input,
        (q) => (q.trim().length >= 2 ? searchPatients(q, 8) : []),
        (p) => [
          h('div', { class: 'ac-main', dir: 'auto' }, h('b', null, p.name)),
          h('span', { class: 'ac-count' }, t(`${p.entries.length} ordonnance${p.entries.length > 1 ? 's' : ''}`)),
          h('div', { class: 'ac-sub' }, [p.birthDate, p.insurance, t('Dernière ordonnance') + ' : ' + entryDate(p.entries[0])].filter(Boolean).join(' · ')),
        ],
        (p) => {
          const vals = { patientName: p.name, birthDate: p.birthDate, insurance: p.insurance };
          for (const [k, v] of Object.entries(vals)) {
            if (!v) continue;
            doc.values[k] = v;
            if (inputs[k]) inputs[k].value = v;
          }
          touch();
          (inputs.birthDate && !p.birthDate ? inputs.birthDate : inputs.insurance)?.focus();
        }
      );
    }
    return h('label', { class: 'field' + (f.id === 'patientName' || f.id === 'amountLetters' ? ' wide' : '') }, h('span', null, f.label), control);
  }

  function fieldsSection() {
    // Une saisie par valeur : les trois cases d'une date (jour, mois, année) partagent le même champ.
    const seen = new Set();
    const fields = store
      .layout()
      .fields.filter((f) => f.kind === 'text' && f.on !== false && (!f.legacy || doc.values[f.id])) // ancien texte : seulement s'il y en a un
      .map((f) => ({ id: f.from || f.id, group: f.group, label: f.from ? f.fromLabel || f.label : f.label }))
      .filter((f) => !seen.has(f.id) && seen.add(f.id));
    // Champs simples, et une seule saisie par durée, à la place de sa première case.
    const controls = (list) =>
      list.flatMap((f) => (!f.group ? [valueInput(f)] : list.find((x) => x.group === f.group) === f ? [durationInput(DURATIONS.find((d) => d.id === f.group), list)] : []));
    if (mode === 'preset')
      return h('section', { class: 'card' }, h('h3', null, 'Champs pré-remplis'), h('p', { class: 'hint' }, 'Laissez vide ce qui change à chaque patient. La date du jour est ajoutée automatiquement.'), h('div', { class: 'grid' }, controls(fields.filter((f) => f.id !== 'date'))));
    const quick = QUICK_FIELDS.map((id) => fields.find((f) => f.id === id)).filter(Boolean);
    const rest = fields.filter((f) => !QUICK_FIELDS.includes(f.id));
    return [
      h('section', { class: 'card patient' }, h('h3', null, 'Patient'), h('div', { class: 'grid' }, quick.map(valueInput)), alertBox),
      h('details', { class: 'card', open: rest.some((f) => doc.values[f.id]) }, h('summary', null, 'Autres champs (code maladie, arrêt de travail, frais…)'), h('div', { class: 'grid' }, controls(rest))),
    ];
  }

  // ----- Médicaments -----
  function medRow(m) {
    const idx = () => doc.meds.indexOf(m);
    const badge = h('span', { class: 'bg-slot' }, bgBadge(m.bg));
    const addRowIfLast = () => {
      if (idx() !== doc.meds.length - 1) return;
      const next = emptyMed();
      doc.meds.push(next);
      medRows.append(medRow(next)); // on ajoute sans reconstruire : la saisie en cours n'est pas interrompue
    };
    const text = (key, placeholder, cls) => {
      const input = h('input', {
        class: 'input ' + cls,
        type: 'text',
        dir: 'auto',
        placeholder,
        'aria-label': placeholder,
        value: m[key] || '',
        autocomplete: 'off',
        oninput: () => {
          m[key] = input.value;
          if (key === 'drug' && m.bg) (m.bg = ''), badge.replaceChildren();
          if (input.value.trim()) addRowIfLast();
          touch();
        },
      });
      styled(input, 'med.' + key, m, key);
      return input;
    };
    const drug = text('drug', 'Médicament', 'm-drug');
    const dose = text('dose', 'Dose', 'm-dose');
    const freq = text('freq', 'Fréquence', 'm-freq');
    const duration = text('duration', 'Durée', 'm-dur');
    autocomplete(drug, (d) => {
      Object.assign(m, { drug: drugLabel(d), bg: d.bg || '' });
      if (d.mine) Object.assign(m, { dose: d.dose || m.dose, freq: d.freq || m.freq, duration: d.duration || m.duration });
      drug.value = m.drug;
      paintStar(star, m);
      dose.value = m.dose;
      freq.value = m.freq;
      duration.value = m.duration;
      badge.replaceChildren(bgBadge(m.bg) || '');
      addRowIfLast();
      touch();
      dose.focus();
    });
    const move = (d) => {
      const i = idx();
      const j = i + d;
      if (j < 0 || j >= doc.meds.length) return;
      [doc.meds[i], doc.meds[j]] = [doc.meds[j], doc.meds[i]];
      renderMeds();
      touch();
    };
    const del = () => {
      doc.meds.splice(idx(), 1);
      if (!doc.meds.length) doc.meds.push(emptyMed());
      renderMeds();
      touch();
    };
    const star = h('button', { type: 'button', class: 'icon star-btn', onclick: () => toggleMyDrug(m, star) }, '★');
    paintStar(star, m);
    drug.addEventListener('input', () => paintStar(star, m));
    const row = h(
      'div',
      { class: 'med' + (m.ns ? ' is-ns' : '') },
      h(
        'label',
        { class: 'ns', title: 'Non Substituable : le pharmacien doit délivrer exactement cette marque' },
        h('input', { type: 'checkbox', checked: !!m.ns, onchange: (e) => ((m.ns = e.target.checked), row.classList.toggle('is-ns', m.ns), touch()) }),
        h('span', null, 'NS')
      ),
      h('div', { class: 'med-drug' }, h('div', { class: 'ac-wrap' }, drug), badge),
      dose,
      freq,
      duration,
      h(
        'div',
        { class: 'med-tools' },
        star,
        h('button', { type: 'button', class: 'icon', title: 'Monter', onclick: () => move(-1) }, '↑'),
        h('button', { type: 'button', class: 'icon', title: 'Descendre', onclick: () => move(1) }, '↓'),
        h('button', { type: 'button', class: 'icon', title: 'Supprimer la ligne', onclick: del }, '✕')
      )
    );
    return row;
  }

  function renderMeds() {
    bar.show(null);
    medRows.replaceChildren(...doc.meds.map(medRow));
  }

  // ★ : ajoute le médicament à « Mes médicaments », ou l'en retire s'il y est déjà.
  const findMyDrug = (m) => store.findMyDrug(m.drug);
  function paintStar(btn, m) {
    const on = !!findMyDrug(m);
    btn.classList.toggle('on', on);
    btn.title = t(on ? 'Retirer de mes médicaments' : 'Ajouter à mes médicaments');
    btn.setAttribute('aria-pressed', String(on));
  }
  async function toggleMyDrug(m, btn) {
    if (!m.drug.trim()) return toast('Saisissez d’abord le médicament.');
    const existing = findMyDrug(m);
    if (existing) {
      await store.remove(existing.id);
      await store.dedupeMyDrugs();
      toast('Retiré de « Mes médicaments ».');
    } else {
      await store.put('mydrug', { name: m.drug.trim(), strength: '', form: '', bg: m.bg || '', dose: m.dose, freq: m.freq, duration: m.duration });
      toast('Ajouté à « Mes médicaments » avec sa posologie.');
    }
    paintStar(btn, m);
  }

  // ----- Actions -----
  async function saveToPreset() {
    if (!preset) return saveAsNew();
    await store.put('preset', { ...store.get(preset.id)?.data, ...preset.data, doc: cleanDoc(doc, true) }, preset.id);
    preset = store.get(preset.id);
    toast(`Modèle « ${preset.data.name} » mis à jour.`);
  }

  async function saveAsNew() {
    const name = h('input', { class: 'input', type: 'text', dir: 'auto', value: preset ? preset.data.name + ' (copie)' : '' });
    const folder = folderSelect(preset?.data.folderId || '');
    const ok = await dialog({
      title: 'Nouveau modèle',
      body: [h('label', { class: 'field' }, h('span', null, 'Nom du modèle'), name), h('label', { class: 'field' }, h('span', null, 'Dossier'), folder), h('p', { class: 'hint' }, 'Le nom et la date de naissance du patient ne sont pas enregistrés dans le modèle.')],
      buttons: [
        { label: 'Annuler', value: null },
        { label: 'Enregistrer', class: 'primary', value: () => (name.value.trim() ? true : undefined) },
      ],
    });
    if (!ok) return;
    preset = await store.put('preset', { name: name.value.trim(), folderId: folder.value, favorite: false, doc: cleanDoc(doc, true) });
    title.textContent = preset.data.name;
    toast('Modèle enregistré.');
  }

  async function savePresetMode() {
    if (!meta.name.trim()) return toast('Donnez un nom au modèle.', 'error');
    const data = { name: meta.name.trim(), folderId: meta.folderId, favorite: meta.favorite, doc: cleanDoc(doc, false) };
    preset = await store.put('preset', data, preset?.id);
    dirty = false;
    toast('Modèle enregistré.');
    opts.onBack();
  }

  async function print() {
    const blocked = store.accessBlock();
    if (blocked) return void toast(blocked, 'error');
    const layout = store.layout();
    const settings = store.settings();
    const { pages, count, per } = splitPages(doc, layout);
    if (!count && !(await confirmBox('Aucun médicament', 'Cette ordonnance ne contient aucune ligne de prescription. Imprimer quand même ?', 'Imprimer'))) return;
    if (count > per && !doc.split) {
      const ok = await confirmBox(
        'Trop de médicaments pour un formulaire',
        `Cette ordonnance contient ${count} médicaments et le formulaire n'a que ${per} lignes. Voulez-vous la répartir sur ${pages.length} formulaires ?`,
        `Répartir sur ${pages.length} formulaires`
      );
      if (!ok) return;
      doc.split = true;
      refresh();
    }
    const copies = settings.printerType === 'inkjet' ? Math.max(1, Math.min(3, settings.copies)) : 1;
    const sheets = pages.length * copies;
    if (sheets > 1) {
      const text =
        settings.printerType === 'inkjet'
          ? `${sheets} feuilles vont être imprimées` + (pages.length > 1 ? ` (${pages.length} formulaires × ${copies} feuillets).` : ` : ${copies} fois la même ordonnance, une par feuillet (blanc, rose, jaune).`) + ' Placez les feuillets séparés dans le bac, dans l’ordre.'
          : `${pages.length} formulaires vont être imprimés. Placez ${pages.length} liasses dans l'imprimante.`;
      if (!(await confirmBox('Prêt à imprimer', text, 'Imprimer'))) return;
    }
    await printPages(layout, settings, pages, { copies });
    const who = (doc.values.patientName || '').trim();

    // Après l'impression : enregistrer dans l'historique, ou demander (réglage « Après l'impression »).
    let choice = 'save';
    if (settings.afterPrint !== 'save') {
      choice = await dialog({
        title: opts.historyId ? 'Enregistrer les modifications ?' : 'Enregistrer l’ordonnance ?',
        body: h('p', { class: 'hint', dir: 'auto' }, (who ? t('Ordonnance de') + ' ' + who : t('Ordonnance sans nom')) + (doc.values.date ? ' — ' + doc.values.date : '')),
        className: 'dlg-save',
        buttons: [
          { label: '✔ Enregistrer', value: 'save', class: 'primary big', autofocus: true },
          { label: 'Ne pas enregistrer', value: 'discard', class: 'quiet-danger' },
          { label: '← Revenir à l’ordonnance', value: 'back', class: 'ghost' },
        ],
      });
      if (!choice || choice === 'back') return; // l'ordonnance reste ouverte, rien n'est enregistré
    }
    if (choice === 'discard') {
      dirty = false;
      opts.onPrinted?.(opts.historyId ? 'Modifications non enregistrées.' : 'Ordonnance non enregistrée.', opts.historyId || opts.sourceId || null, 'info');
      return;
    }
    let savedId = opts.historyId;
    if (opts.historyId) await saveHistoryEdit(true); // modification : la même ordonnance, pas une nouvelle
    else
      savedId = (await store.put('history', {
        at: Date.now(),
        patient: who,
        date: doc.values.date || '',
        presetName: preset?.data.name || opts.presetName || '',
        doc: cleanDoc(doc, false),
      })).id;
    // Retour à l'accueil (ou au dossier du patient), avec confirmation.
    const msg = opts.historyId
      ? who ? `✔ Ordonnance de ${who} mise à jour dans l’historique.` : '✔ Ordonnance mise à jour dans l’historique.'
      : who ? `✔ Ordonnance de ${who} enregistrée dans l’historique.` : '✔ Ordonnance enregistrée dans l’historique.';
    opts.onPrinted?.(msg, savedId);
  }

  // Enregistrer sans imprimer : l'ordonnance attend dans « À imprimer », sur tous les appareils du compte.
  async function saveForLater() {
    const blocked = store.accessBlock();
    if (blocked) return void toast(blocked, 'error');
    const who = (doc.values.patientName || '').trim();
    if (!doc.meds.some((m) => medText(m)) && !(await confirmBox('Aucun médicament', 'Cette ordonnance ne contient aucune ligne de prescription. Enregistrer quand même ?', 'Enregistrer'))) return;
    if (!who && !(await confirmBox('Aucun nom de patient', 'Sans nom, cette ordonnance sera difficile à retrouver pour l’imprimer. Enregistrer quand même ?', 'Enregistrer'))) return;
    const { id } = await store.put('history', {
      at: Date.now(),
      patient: who,
      date: doc.values.date || '',
      presetName: preset?.data.name || opts.presetName || '',
      doc: cleanDoc(doc, false),
      toPrint: true,
    });
    dirty = false;
    opts.onPrinted?.(who ? `✔ Ordonnance de ${who} enregistrée, à imprimer.` : '✔ Ordonnance enregistrée, à imprimer.', id);
  }

  // « Modifier » depuis l'historique : met à jour l'ordonnance existante au lieu d'en ajouter une.
  async function saveHistoryEdit(printed = false) {
    const existing = store.get(opts.historyId);
    const { toPrint, ...before } = existing?.data || { at: Date.now(), presetName: opts.presetName || '' };
    await store.put(
      'history',
      {
        ...before,
        ...(printed ? { printedAt: Date.now() } : toPrint ? { toPrint } : {}),
        patient: (doc.values.patientName || '').trim(),
        date: doc.values.date || '',
        doc: cleanDoc(doc, false),
        editedAt: Date.now(),
      },
      opts.historyId
    );
    dirty = false;
  }
  async function saveEdit() {
    await saveHistoryEdit();
    const who = (doc.values.patientName || '').trim();
    opts.onPrinted?.(who ? `✔ Ordonnance de ${who} mise à jour dans l’historique.` : '✔ Ordonnance mise à jour dans l’historique.', opts.historyId);
  }

  // ----- Mise en page -----
  const title = h('h2', { class: 'ed-title', dir: 'auto' }, opts.title || preset?.data.name || 'Ordonnance vierge');
  // Quitter par le logo : demander s'il y a une saisie en cours, y compris pour une nouvelle ordonnance.
  const confirmLeave = async () => {
    if (!dirty && !(mode === 'ordonnance' && !opts.historyId && (doc.values.patientName || '').trim())) return true;
    const text = mode === 'preset' ? 'Quitter sans enregistrer ce modèle ?' : opts.historyId ? 'Quitter sans enregistrer les modifications de cette ordonnance ?' : 'Quitter cette ordonnance ? Ce que vous avez saisi sera perdu.';
    return !!(await confirmBox(mode === 'ordonnance' && !opts.historyId ? 'Ordonnance en cours' : 'Modifications non enregistrées', text, 'Quitter', true));
  };
  const back = async () => {
    if (mode === 'preset' && dirty && !(await confirmBox('Modifications non enregistrées', 'Quitter sans enregistrer ce modèle ?', 'Quitter', true))) return;
    if (opts.historyId && dirty && !(await confirmBox('Modifications non enregistrées', 'Quitter sans enregistrer les modifications de cette ordonnance ?', 'Quitter', true))) return;
    opts.onBack();
  };

  const header =
    mode === 'preset'
      ? h('div', { class: 'ed-head' }, h('button', { type: 'button', class: 'btn', onclick: back }, '← Retour'), h('h2', { class: 'ed-title' }, preset ? 'Modifier le modèle' : 'Nouveau modèle'), h('div', { class: 'spacer' }), h('button', { type: 'button', class: 'btn primary big', onclick: savePresetMode }, 'Enregistrer le modèle'))
      : h(
          'div',
          { class: 'ed-head' },
          h('button', { type: 'button', class: 'btn', onclick: back }, opts.backLabel || '← Modèles'),
          title,
          h('div', { class: 'spacer' }),
          opts.historyId ? h('button', { type: 'button', class: 'btn', id: 'save-edit-btn', onclick: saveEdit, title: 'Met à jour cette ordonnance dans l’historique, sans l’imprimer' }, '✔ Enregistrer') : h('button', { type: 'button', class: 'btn', id: 'save-later-btn', onclick: saveForLater, title: 'L’ordonnance attend dans l’historique : on peut l’imprimer plus tard, ou depuis un autre ordinateur' }, 'Enregistrer sans imprimer'),
          preset ? h('button', { type: 'button', class: 'btn', onclick: saveToPreset, title: 'Enregistre les médicaments et champs actuels dans le modèle (sans le nom du patient)' }, 'Enregistrer dans le modèle') : null,
          h('button', { type: 'button', class: 'btn', onclick: saveAsNew }, 'Nouveau modèle…'),
          h('button', { type: 'button', class: 'btn primary big', id: 'print-btn', onclick: print }, '🖨 Imprimer')
        );

  let metaCard = null;
  if (mode === 'preset') {
    const name = h('input', { class: 'input', type: 'text', dir: 'auto', value: meta.name, placeholder: 'ex. Diabète type 2 – début', oninput: () => ((meta.name = name.value), (dirty = true)) });
    const folder = folderSelect(meta.folderId);
    folder.addEventListener('change', () => ((meta.folderId = folder.value), (dirty = true)));
    metaCard = h(
      'section',
      { class: 'card patient' },
      h('div', { class: 'grid' }, h('label', { class: 'field wide' }, h('span', null, 'Nom du modèle'), name), h('label', { class: 'field' }, h('span', null, 'Dossier'), folder), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: meta.favorite, onchange: (e) => ((meta.favorite = e.target.checked), (dirty = true)) }), ' ★ Favori (épinglé en haut)'))
    );
  }

  renderMeds();
  const el = h(
    'div',
    { class: 'editor' },
    header,
    h(
      'div',
      { class: 'ed-cols' },
      h(
        'div',
        { class: 'ed-form' },
        metaCard,
        fieldsSection(),
        h(
          'section',
          { class: 'card' },
          h('h3', null, 'Médicaments, traitements et examens prescrits'),
          h('p', { class: 'hint' }, 'Cochez NS (Non Substituable) pour imposer la marque : un « X » sera imprimé dans la case. B = marque, G = générique.'),
          medRows
        )
      ),
      h('div', { class: 'ed-preview' }, h('div', { class: 'preview-sticky' }, pageTabs, previewHost, warnings, h('p', { class: 'hint' }, 'Aperçu : le fond du formulaire n’est pas imprimé, seul le texte l’est.')))
    )
  );
  header.append(bar.el);
  // Toucher ailleurs que dans une case ou dans la barre : plus rien à mettre en forme.
  el.addEventListener('pointerdown', (e) => e.target.closest('.can-style, .stylebar, label') || bar.show(null));
  refresh();
  paintAlert();
  queueMicrotask(() => el.querySelector(mode === 'preset' ? '.card input' : '.patient input')?.focus());
  el.confirmLeave = confirmLeave;
  return el;
}
