// Valeurs par défaut. Tout est en millimètres et modifiable dans Réglages > Calibration ;
// ces positions sont un point de départ à ajuster sur le vrai formulaire.

const f = (id, label, x, y, w, extra = {}) => ({ id, label, kind: 'text', x, y, w, h: 6, size: 0, align: 'left', on: true, ...extra });

// Positions relevées sur le scan du formulaire, pour une page mesurée de 151 × 182 mm.
// Le scan est une photo : prévoir quelques millimètres d'écart, à corriger dans la calibration.
const dateParts = (from, fromLabel, xs, y, w) =>
  ['jour', 'mois', 'année'].map((p, i) =>
    f(`${from}-${i}`, `${fromLabel} – ${p}`, xs[i], y, w, { from, fromLabel, part: i, align: 'center', h: 5 })
  );

// Durées (arrêt de travail, traitement) : deux lignes de cinq cases sur le formulaire.
// 1re case : un mot (« de », « à »…) ; 2e : toujours vide ; puis jour, mois, année.
// Dans une ordonnance : values.workStop1 = le mot, values.workStop1d = la date ; de même pour la ligne 2.
export const DURATIONS = [
  { id: 'workStop', label: "Durée d'arrêt de travail", short: 'Arrêt de travail' },
  { id: 'treatmentDuration', label: 'Durée estimée du traitement', short: 'Durée du traitement' },
];
export const DURATION_DATES = DURATIONS.flatMap((d) => [d.id + '1d', d.id + '2d']);
const durationFields = (id, word, days) => {
  const { short } = DURATIONS.find((d) => d.id === id);
  return [46.7, 51.9].flatMap((y, i) => {
    const n = i + 1;
    return [
      f(id + n, `${short}, mot ${n}`, word[0], y, word[1], { h: 5, align: 'center', group: id }),
      ...dateParts(`${id}${n}d`, `${short}, date ${n}`, days.map((d) => d[0]), y, 0).map((p, k) => ({ ...p, w: days[k][1], group: id })),
    ];
  });
};

const fields = [
  f('patientName', 'Nom et prénom du patient', 78.5, 29.5, 44.5, { h: 5.0 }), // s'arrête avant le libellé arabe
  ...dateParts('birthDate', 'Date de naissance', [87.0, 98.0, 107.5], 35.5, 10.0),
  f('insurance', "L'assurance", 10.5, 43.0, 43.0, { h: 5.0 }),
  ...dateParts('date', 'Date', [21.5, 28.5, 35.5], 52.0, 7.0),
  f('diseaseCode', 'Code de la maladie', 10.5, 60.5, 43.0, { h: 5.0 }),
  ...durationFields('workStop', [55.5, 10.0], [[73.6, 7.5], [81.7, 7.9], [90.1, 10.0]]),
  ...durationFields('treatmentDuration', [100.7, 8.5], [[117.2, 7.1], [124.9, 6.9], [133.5, 10.0]]),
  // Anciennes ordonnances : ces durées étaient un seul texte libre, encore imprimé tel quel.
  f('workStop', "Durée d'arrêt de travail (ancien texte)", 56.5, 46.5, 43.0, { h: 5.0, legacy: true }),
  f('treatmentDuration', 'Durée estimée du traitement (ancien texte)', 102.0, 46.5, 41.0, { h: 5.0, legacy: true }),
  f('actNature', "Nature de l'acte médical", 67.0, 57.5, 25.0, { h: 5.0 }),
  f('consultFee', 'Frais de consultation', 67.0, 63.0, 25.0, { h: 5.0 }),
  f('transportFee', 'Frais de transport', 67.0, 68.0, 25.0, { h: 5.0 }),
  f('treatmentsDone', 'Traitements effectués par le médecin', 118.0, 57.5, 12.0, { h: 5.0 }),
  f('ordonnanceCount', 'Ordonnance médicale Nbre', 112.5, 63.0, 22.5, { h: 5.0 }),
  f('priorAgreement', 'Une entente préalable', 111.0, 68.0, 27.0, { h: 5.0 }),
];
// 7 lignes de prescription : case NS à gauche, texte sur deux lignes possibles.
[79.5, 88.5, 99.0, 109.0, 119.0, 129.5, 140.0].forEach((top, i) => {
  fields.push(f('ns' + (i + 1), 'NS ' + (i + 1), 58.5, top + 0.5, 8.5, { kind: 'ns', align: 'center', h: 8.5, size: 13 }));
  fields.push(f('med' + (i + 1), 'Médicament ' + (i + 1), 69.0, top + 0.5, 75.0, { kind: 'med', h: 9, wrap: true }));
});
fields.push(f('amountLetters', 'Montant en lettres', 56.5, 154, 49, { h: 5 }));

export const DEFAULT_SCAN = 'assets/formulaire.svg';

// Positions des cases sur le formulaire dessiné : servent à l'aperçu à l'écran (jamais à l'impression).
export const FORM_LAYOUT = {
  page: { w: 151, h: 182 },
  offset: { dx: 0, dy: 0 },
  fields,
};

// Positions d'impression par défaut, mesurées sur une vraie ordonnance avec l'Epson LQ-350
// (le 24/12/2026). C'est le point de départ de tout nouveau compte et du bouton « Réinitialiser ».
export const PRINT_POSITIONS = {
  patientName: [78.5, 31.5],
  'birthDate-0': [84, 37.5],
  'birthDate-1': [95, 37.5],
  'birthDate-2': [104.5, 37.5],
  insurance: [13, 48],
  'date-0': [21.5, 54],
  'date-1': [28.5, 54],
  'date-2': [35.5, 54],
  diseaseCode: [14, 60.5],
  workStop: [56.5, 48],
  treatmentDuration: [98, 46.5],
  // Lignes des durées : estimées d'après les cases voisines mesurées (pas encore vérifiées sur papier).
  workStop1: [55.5, 48],
  'workStop1d-0': [72.1, 48],
  'workStop1d-1': [79.2, 48],
  'workStop1d-2': [87.1, 48],
  workStop2: [55.5, 53],
  'workStop2d-0': [72.1, 53],
  'workStop2d-1': [79.2, 53],
  'workStop2d-2': [87.1, 53],
  treatmentDuration1: [97.2, 48],
  'treatmentDuration1d-0': [114.2, 48],
  'treatmentDuration1d-1': [121.9, 48],
  'treatmentDuration1d-2': [130.5, 48],
  treatmentDuration2: [97.2, 53],
  'treatmentDuration2d-0': [114.2, 53],
  'treatmentDuration2d-1': [121.9, 53],
  'treatmentDuration2d-2': [130.5, 53],
  actNature: [67, 57.5],
  consultFee: [67, 62],
  transportFee: [67, 66.5],
  treatmentsDone: [115, 56],
  ordonnanceCount: [112.5, 61],
  priorAgreement: [111, 66],
  ns1: [58.5, 80],
  med1: [69, 78],
  ns2: [58.5, 89],
  med2: [69, 88],
  ns3: [58.5, 99.5],
  med3: [69, 98.5],
  ns4: [58.5, 109.5],
  med4: [69, 107.5],
  ns5: [58.5, 119.5],
  med5: [69, 116.5],
  ns6: [58.5, 130],
  med6: [69, 128],
  ns7: [58.5, 140.5],
  med7: [69, 138.5],
  amountLetters: [58.5, 150],
};

// Décalage global de référence : affiché « 0 ; 0 » dans la calibration.
export const REF_OFFSET = { dx: 0, dy: -6 };

export const DEFAULT_LAYOUT = {
  page: { w: 151, h: 182 }, // mesuré à la règle : 15,1 × 18,2 cm
  offset: { ...REF_OFFSET }, // décalage global (calibration de l'imprimante)
  fields: fields.map((fd) => (PRINT_POSITIONS[fd.id] ? { ...fd, x: PRINT_POSITIONS[fd.id][0], y: PRINT_POSITIONS[fd.id][1] } : { ...fd })),
};

// Calibration enregistrée avant les lignes de durées : on les ajoute, déplacées comme l'ancienne case si elle l'avait été.
export function withDurations(layout) {
  if (layout.fields.some((x) => x.id === 'workStop1')) return layout;
  layout.fields = layout.fields.flatMap((old) => {
    if (!DURATIONS.some((d) => d.id === old.id)) return [old];
    const [rx, ry] = PRINT_POSITIONS[old.id];
    const move = (v, d) => Math.round((v + d) * 10) / 10;
    const added = DEFAULT_LAYOUT.fields
      .filter((x) => x.group === old.id)
      .map((x) => ({ ...x, x: move(x.x, old.x - rx), y: move(x.y, old.y - ry), size: old.size || 0, on: old.on !== false }));
    return [...added, { ...old, legacy: true, label: fields.find((x) => x.id === old.id).label }];
  });
  return layout;
}

export const DEFAULT_SETTINGS = {
  printerType: 'impact', // 'impact' (matricielle) ou 'inkjet' (jet d'encre / laser)
  copies: 3, // pour jet d'encre / laser : un passage par feuillet
  fontFamily: 'Arial, Helvetica, sans-serif',
  fontSize: 10,
  afterPrint: 'ask', // 'ask' : demander après l'impression s'il faut enregistrer ; 'save' : toujours enregistrer
  showRecent: true, // historique : afficher « Récents » au-dessus des patients
  bold: true, // texte gras : plus lisible sur les copies rose et jaune
  minFontSize: 7.5,
  autoLockMin: 10,
  scanOpacity: 1,
};

// Champs propres au patient : jamais enregistrés dans un modèle depuis une ordonnance en cours.
export const PATIENT_FIELDS = ['patientName', 'birthDate', 'date', ...DURATION_DATES];
export const QUICK_FIELDS = ['patientName', 'birthDate', 'insurance', 'date'];

export const FONT_CHOICES = [
  ['Arial, Helvetica, sans-serif', 'Arial / Helvetica'],
  ['Verdana, Geneva, sans-serif', 'Verdana'],
  ['Tahoma, Geneva, sans-serif', 'Tahoma'],
  ['"Courier New", Courier, monospace', 'Courier (machine à écrire)'],
];
