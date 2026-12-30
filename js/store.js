// Stockage local chiffré (IndexedDB) + synchronisation chiffrée de bout en bout (Supabase, facultatif).
import { deriveKeys, importKey, exportKey, encryptJSON, decryptJSON } from './crypto.js';
import { DEFAULT_LAYOUT, FORM_LAYOUT, DEFAULT_SETTINGS, DEFAULT_SCAN, withDurations } from './defaults.js';

const DB_NAME = 'ordonnance-app';
const SESSION_KEY = 'ordonnance-unlock';
const CFG_KEY = 'ordonnance-sync-config';

let db;
let key = null;
let authPassword = null;
let email = null;
const mem = new Map(); // id -> { id, type, updatedAt, data }
const listeners = new Set();
const statusListeners = new Set();
let status = { state: 'off', message: '' };

// ---------- IndexedDB ----------
const req = (r) => new Promise((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));
async function open() {
  if (db) return db;
  const r = indexedDB.open(DB_NAME, 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('records', { keyPath: 'id' });
    r.result.createObjectStore('kv');
  };
  db = await req(r);
  return db;
}
const os = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);
export const kvGet = (k) => req(os('kv').get(k));
export const kvSet = (k, v) => req(os('kv', 'readwrite').put(v, k));
const kvDel = (k) => req(os('kv', 'readwrite').delete(k));
const recGet = (id) => req(os('records').get(id));
const recPut = (r) => req(os('records', 'readwrite').put(r));
const recAll = () => req(os('records').getAll());

// ---------- Events ----------
const emit = () => listeners.forEach((fn) => fn());
export const onChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const onStatus = (fn) => (statusListeners.add(fn), fn(status), () => statusListeners.delete(fn));
function setStatus(state, message = '') {
  status = { state, message };
  statusListeners.forEach((fn) => fn(status));
}
export const getStatus = () => status;

// ---------- Sync configuration ----------
// La synchronisation se règle uniquement dans config.js (plus de réglage par appareil).
try {
  localStorage.removeItem(CFG_KEY); // ancien réglage par appareil, désormais ignoré
} catch {}
export function syncConfig() {
  const base = window.ORDONNANCE_CONFIG || {};
  const url = (base.supabaseUrl || '').trim().replace(/\/+$/, '');
  const anon = (base.supabaseAnonKey || '').trim();
  return { url, anon, enabled: !!(url && anon) };
}

// ---------- Account / unlock ----------
export const isUnlocked = () => !!key;
export const currentEmail = () => email;
export async function localAccount() {
  await open();
  return (await kvGet('account')) || null;
}

class AppError extends Error {}
export { AppError };

async function persistUnlock() {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ email, key: await exportKey(key), authPassword }));
}

async function loadAll() {
  mem.clear();
  for (const r of await recAll()) {
    if (r.deleted) continue;
    const p = await decryptJSON(key, r.enc);
    mem.set(r.id, { id: r.id, type: p.type, updatedAt: r.updatedAt, data: p.data });
  }
}

async function wipeLocal() {
  await req(os('records', 'readwrite').clear());
  for (const k of ['account', 'session', 'lastRev', 'access']) await kvDel(k);
  mem.clear();
}

// Les données sont chiffrées avec une clé fixe ; le mot de passe ne sert qu'à ouvrir cette clé.
// (Comptes d'origine : la clé des données est celle dérivée du mot de passe, d'où l'absence de « wrap ».)
async function adopt(e, keys, dataKey = keys.key) {
  email = e;
  key = dataKey;
  authPassword = keys.authPassword;
  await kvSet('account', {
    email,
    check: await encryptJSON(key, { ok: 1 }),
    wrap: await encryptJSON(keys.key, { k: await exportKey(key) }),
  });
}
const opens = async (k, account) => {
  try {
    return (await decryptJSON(k, account.check)).ok === 1;
  } catch {
    return false;
  }
};
// Clé des données ouverte par ce mot de passe, ou null s'il est faux.
async function openAccount(account, keys) {
  let k = keys.key;
  if (account.wrap)
    try {
      k = await importKey((await decryptJSON(keys.key, account.wrap)).k);
    } catch {
      return null;
    }
  return (await opens(k, account)) ? k : null;
}
// Installe un compte sur cet appareil ; les données locales sont gardées si ce sont les mêmes.
async function install(e, keys, dataKey) {
  const account = await kvGet('account');
  if (!(account && account.email === e && (await opens(dataKey, account)))) await wipeLocal();
  await adopt(e, keys, dataKey);
}

// Changement de compte sur cet appareil : ne pas perdre en silence ce qui n'est pas encore synchronisé.
export class UnsyncedError extends AppError {}
async function guardSwitch(e, force) {
  const account = await kvGet('account');
  if (force || !account || account.email === e) return;
  if ((await recAll()).some((r) => r.dirty)) throw new UnsyncedError(`Des modifications de ${account.email} ne sont pas encore synchronisées et seraient perdues.`);
}

const cleanEmail = (raw) => {
  const e = raw.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(e)) throw new AppError('Adresse e-mail invalide.');
  return e;
};
const offline = (err) => new AppError(err instanceof AppError ? err.message : 'Connexion impossible. Vérifiez votre connexion internet.');

// mode: 'login' | 'create'
export async function unlock(rawEmail, password, mode, force = false) {
  await open();
  const e = cleanEmail(rawEmail);
  const cfg = syncConfig();
  let account = await kvGet('account');
  if (account && account.email !== e) {
    if (!cfg.enabled) throw new AppError(`Cet appareil est associé à ${account.email}. Utilisez cette adresse.`);
    await guardSwitch(e, force);
    account = null; // autre compte : remplacé seulement une fois la connexion réussie
  }
  if (mode === 'create' && password.length < 10)
    throw new AppError('Choisissez un mot de passe d’au moins 10 caractères.');
  const keys = await deriveKeys(e, password);

  // Clé des données d'un compte du serveur : la clé enregistrée, sinon celle du mot de passe.
  const joinRemote = async (session) => {
    const secret = await remoteSecret(session.access_token);
    await install(e, keys, secret ? await importKey(secret) : keys.key);
  };

  if (account) {
    const dataKey = await openAccount(account, keys);
    if (dataKey) {
      email = e;
      key = dataKey;
      authPassword = keys.authPassword;
      if (!account.wrap) await adopt(e, keys, dataKey);
    } else {
      // Le mot de passe a peut-être été changé depuis un autre appareil.
      const s = cfg.enabled ? await remoteLogin(e, keys.authPassword).catch(() => null) : null;
      if (!s) throw new AppError('Mot de passe incorrect.');
      await joinRemote(s).catch((err) => { throw offline(err); });
    }
  } else if (mode === 'create') {
    if (cfg.enabled) {
      // Si un compte existe déjà sur le serveur avec ce mot de passe, on le reprend ; sinon on le crée.
      const s = await remoteLogin(e, keys.authPassword).catch(() => null);
      if (s) await joinRemote(s).catch((err) => { throw offline(err); });
      else {
        await remoteSignup(e, keys.authPassword);
        await install(e, keys, keys.key);
      }
    } else await adopt(e, keys);
  } else {
    if (!cfg.enabled) throw new AppError('Aucun accès n’existe encore sur cet appareil. Choisissez « Créer mon accès ».');
    let s;
    try {
      s = await remoteLogin(e, keys.authPassword);
      if (s) await joinRemote(s);
    } catch (err) {
      throw offline(err);
    }
    if (!s) throw new AppError('E-mail ou mot de passe incorrect.');
  }
  await enter();
}

async function enter() {
  await loadAll();
  await loadAccess();
  await persistUnlock();
  startSync();
}

// ---------- Mot de passe oublié : code envoyé par e-mail ----------
export async function requestReset(rawEmail) {
  await open();
  const e = cleanEmail(rawEmail);
  let r;
  try {
    r = await http('POST', '/auth/v1/recover', { email: e });
  } catch (err) {
    throw offline(err);
  }
  if (r.status === 429) throw new AppError('Trop de demandes. Patientez quelques minutes avant de redemander un code.');
  if (!r.ok) throw new AppError('L’envoi du code a échoué (' + r.status + '). Réessayez plus tard.');
  return { email: e, token: null, secret: null };
}

// ticket : renvoyé par requestReset. Le code ne sert qu'une fois : une fois accepté, on garde la session
// dans le ticket pour pouvoir réessayer si la suite échoue.
export async function confirmReset(ticket, code, newPw, force = false) {
  if (newPw.length < 10) throw new AppError('Le nouveau mot de passe doit contenir au moins 10 caractères.');
  await guardSwitch(ticket.email, force);
  try {
    if (!ticket.session) {
      const r = await http('POST', '/auth/v1/verify', { type: 'recovery', email: ticket.email, token: code.replace(/\D/g, '') });
      if (r.status === 429) throw new AppError('Trop d’essais. Patientez quelques minutes.');
      if (!r.ok || !r.json?.access_token) throw new AppError('Code incorrect ou expiré.');
      ticket.session = r.json;
    }
    const token = ticket.session.access_token;
    // Sans la clé enregistrée, un nouveau mot de passe rendrait les données illisibles : on s'arrête avant.
    const secret = await remoteSecret(token);
    if (!secret)
      throw new AppError('La récupération n’est pas encore activée pour ce compte : le mot de passe n’a pas été changé.');
    const dataKey = await importKey(secret);
    const keys = await deriveKeys(ticket.email, newPw);
    const r = await http('PUT', '/auth/v1/user', { password: keys.authPassword }, token);
    const same = r.json?.error_code === 'same_password' || r.json?.code === 'same_password';
    if (!r.ok && !same) throw new AppError('Le mot de passe n’a pas été changé (' + r.status + '). Réessayez.');
    await install(ticket.email, keys, dataKey);
    await saveSession(ticket.session);
  } catch (err) {
    throw offline(err);
  }
  await enter();
}

// Reprise après rechargement de la page (même onglet uniquement).
export async function resume() {
  await open();
  const raw = sessionStorage.getItem(SESSION_KEY);
  if (!raw) return false;
  try {
    const s = JSON.parse(raw);
    const account = await kvGet('account');
    if (!account || account.email !== s.email) throw 0;
    const k = await importKey(s.key);
    await decryptJSON(k, account.check);
    email = s.email;
    key = k;
    authPassword = s.authPassword;
    await loadAll();
    await loadAccess();
    startSync();
    return true;
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
    return false;
  }
}

export function lock() {
  key = null;
  authPassword = null;
  recovery = null;
  access = null;
  mem.clear();
  sessionStorage.removeItem(SESSION_KEY);
  clearInterval(syncTimer);
  clearTimeout(syncDebounce);
  setStatus('off');
}

export async function changePassword(oldPw, newPw) {
  if (newPw.length < 10) throw new AppError('Le nouveau mot de passe doit contenir au moins 10 caractères.');
  const old = await deriveKeys(email, oldPw);
  if (old.authPassword !== authPassword) throw new AppError('Mot de passe actuel incorrect.');
  const next = await deriveKeys(email, newPw);
  let dataKey = key;
  if (syncConfig().enabled) {
    const failed = 'Synchronisation impossible pour le moment : le mot de passe n’a pas été changé. Réessayez en ligne.';
    await syncNow();
    if (status.state !== 'ok') throw new AppError(failed);
    const secret = await remoteSecret(await ensureSession());
    if (secret === undefined) dataKey = next.key; // table « recovery » absente : la clé suit le mot de passe
    else if (secret !== (await exportKey(key))) throw new AppError(failed);
    await api('PUT', '/auth/v1/user', { password: next.authPassword });
  }
  const rekey = dataKey !== key;
  await adopt(email, next, dataKey);
  if (rekey) {
    const now = Date.now();
    for (const r of mem.values()) {
      r.updatedAt = now;
      await recPut({ id: r.id, updatedAt: now, deleted: 0, dirty: 1, enc: await encryptJSON(key, { type: r.type, data: r.data }) });
    }
  }
  await persistUnlock();
  scheduleSync();
}

// ---------- Records ----------
export const uid = () =>
  crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
export const all = (type) => [...mem.values()].filter((r) => r.type === type);
export const get = (id) => mem.get(id) || null;

export async function put(type, data, id = uid()) {
  const rec = { id, type, updatedAt: Date.now(), data: structuredClone(data) };
  mem.set(id, rec);
  await recPut({ id, updatedAt: rec.updatedAt, deleted: 0, dirty: 1, enc: await encryptJSON(key, { type, data }) });
  emit();
  scheduleSync();
  return rec;
}

export async function remove(id) {
  mem.delete(id);
  await recPut({ id, updatedAt: Date.now(), deleted: 1, dirty: 1, enc: '' });
  emit();
  scheduleSync();
}

// « Mes médicaments » : un médicament n'y figure qu'une fois (comparaison sans casse ni accents).
const drugKey = (name) =>
  String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
export const findMyDrug = (name, exceptId) => all('mydrug').find((r) => r.id !== exceptId && drugKey(r.data.name) === drugKey(name)) || null;

// Supprime les doublons déjà présents (en gardant celui qui a une posologie, sinon le plus récent).
export async function dedupeMyDrugs() {
  const groups = new Map();
  for (const r of all('mydrug')) {
    const k = drugKey(r.data.name);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  let removed = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const score = (r) => [r.data.dose, r.data.freq, r.data.duration].filter(Boolean).length;
    list.sort((a, b) => score(b) - score(a) || b.updatedAt - a.updatedAt);
    for (const r of list.slice(1)) {
      await remove(r.id);
      removed++;
    }
  }
  return removed;
}

export const settings = () => ({ ...DEFAULT_SETTINGS, ...(get('settings')?.data || {}) });
export const saveSettings = (patch) => put('settings', { ...settings(), ...patch }, 'settings');
export const layout = () => withDurations(structuredClone(get('layout')?.data || DEFAULT_LAYOUT));
// Pour l'affichage (aperçu, historique, vignettes) : les champs à leur place sur le formulaire dessiné,
// sans les décalages de calibration, qui ne servent qu'à l'impression et à l'écran de calibration.
// Taille, police, champs ajoutés ou masqués restent ceux de la calibration.
export function previewLayout() {
  const l = layout();
  const home = new Map(FORM_LAYOUT.fields.map((f) => [f.id, f]));
  l.offset = { dx: 0, dy: 0 };
  l.page = { ...FORM_LAYOUT.page };
  for (const f of l.fields) {
    const d = home.get(f.id);
    if (d) Object.assign(f, { x: d.x, y: d.y });
  }
  return l;
}
export const saveLayout = (l) => put('layout', l, 'layout');
export const scan = () => get('scan')?.data?.image || DEFAULT_SCAN;
export const hasCustomScan = () => !!get('scan')?.data?.image;

// ---------- Supabase (REST, sans bibliothèque) ----------
async function http(method, path, body, token) {
  const cfg = syncConfig();
  const headers = { apikey: cfg.anon, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (method === 'POST' && path.startsWith('/rest/'))
    headers.Prefer = `resolution=${path.startsWith('/rest/v1/recovery') ? 'ignore' : 'merge'}-duplicates,return=minimal`;
  const res = await fetch(cfg.url + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return { ok: res.ok, status: res.status, json };
}

async function saveSession(j) {
  const s = {
    access_token: j.access_token,
    refresh_token: j.refresh_token,
    expires_at: Date.now() + (j.expires_in || 3600) * 1000,
  };
  await kvSet('session', s);
  return s;
}

// Renvoie la session, ou null si les identifiants sont refusés. Lève une erreur en cas de panne réseau.
async function remoteLogin(e, pw) {
  const r = await http('POST', '/auth/v1/token?grant_type=password', { email: e, password: pw });
  if (r.ok && r.json?.access_token) return saveSession(r.json);
  if (r.status === 400 || r.status === 401 || r.status === 422) {
    const msg = JSON.stringify(r.json || '').toLowerCase();
    if (msg.includes('not confirmed'))
      throw new AppError('Adresse e-mail non confirmée : cliquez sur le lien reçu par e-mail, puis réessayez.');
    return null;
  }
  throw new Error('HTTP ' + r.status);
}

async function remoteSignup(e, pw) {
  const r = await http('POST', '/auth/v1/signup', { email: e, password: pw });
  if (r.ok && r.json?.access_token) return saveSession(r.json);
  if (r.ok) return null; // e-mail de confirmation envoyé
  const msg = JSON.stringify(r.json || '').toLowerCase();
  if (msg.includes('already')) throw new AppError('Un compte existe déjà avec cet e-mail : mot de passe incorrect.');
  if (msg.includes('database error') || msg.includes('invited'))
    throw new AppError('Cette adresse n’est pas encore autorisée. Demandez une invitation avant de créer votre accès.');
  if (msg.includes('signup') && msg.includes('disabled'))
    throw new AppError('La création de compte est désactivée sur le serveur de synchronisation.');
  throw new AppError('Création du compte de synchronisation impossible (' + r.status + ').');
}

async function ensureSession() {
  let s = await kvGet('session');
  if (s && s.expires_at - Date.now() > 60000) return s.access_token;
  if (s?.refresh_token) {
    const r = await http('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh_token });
    if (r.ok && r.json?.access_token) return (await saveSession(r.json)).access_token;
  }
  s = await remoteLogin(email, authPassword);
  // Ne jamais recréer un compte d'ici : il a pu être supprimé volontairement sur le serveur.
  if (!s) throw new AppError('Connexion refusée : le mot de passe a été changé sur un autre appareil, ou le compte a été supprimé. Verrouillez puis reconnectez-vous.');
  return s.access_token;
}

async function api(method, path, body) {
  const token = await ensureSession();
  const r = await http(method, path, body, token);
  if (!r.ok) throw new Error((r.json && (r.json.message || r.json.msg)) || 'HTTP ' + r.status);
  return r.json;
}

// ---------- Clé de secours (table « recovery ») ----------
// Permet « Mot de passe oublié » : après le code reçu par e-mail, le médecin retrouve la clé de ses données.
// Contrepartie acceptée par l'utilisateur : qui contrôle sa boîte e-mail ou le projet Supabase peut lire les données.
let recovery = null; // 'ok' | 'missing' (table absente) | null (pas encore vérifié)
export const recoveryState = () => recovery;

// La clé enregistrée, null s'il n'y en a pas, undefined si la table n'existe pas encore.
async function remoteSecret(token) {
  const r = await http('GET', '/rest/v1/recovery?select=secret', null, token);
  if (r.ok) return r.json?.[0]?.secret || null;
  if (r.status === 404) return undefined;
  throw new Error('HTTP ' + r.status);
}

async function ensureRecovery(k) {
  if (recovery === 'ok') return;
  const secret = await remoteSecret(await ensureSession());
  if (secret === undefined) return void (recovery = 'missing');
  if (secret === null) {
    // N'enregistrer que la clé qui ouvre vraiment les données du serveur.
    const [last] = await api('GET', '/rest/v1/records?select=data&deleted=is.false&order=rev.desc&limit=1');
    if (last) await decryptJSON(k, last.data);
    if (key !== k) return;
    await api('POST', '/rest/v1/recovery?on_conflict=user_id', [{ secret: await exportKey(k) }]);
  }
  if (key === k) recovery = 'ok';
}

// ---------- Accès actif ou suspendu ----------
// Le propriétaire du site suspend un médecin en décochant « active » dans la table « invitations ».
// Suspendu : lecture, notes et sauvegarde restent possibles ; écrire et imprimer une ordonnance, non.
// La réponse est gardée sur l'appareil. Hors ligne, elle vaut OFFLINE_DAYS jours, puis il faut se reconnecter.
const DAY = 86400000;
const OFFLINE_DAYS = 7;
const WARN_DAYS = 5;
let access = null; // { ok, at }
const accessListeners = new Set();
export const onAccess = (fn) => accessListeners.add(fn);

async function setAccess(ok) {
  access = { ok, at: Date.now() };
  await kvSet('access', access);
  accessListeners.forEach((fn) => fn());
}
async function loadAccess() {
  access = (await kvGet('access')) || null;
  if (!access) await setAccess(true); // premier passage : le délai commence maintenant
}
async function checkAccess(k) {
  const token = await ensureSession();
  const r = await http('POST', '/rest/v1/rpc/account_active', {}, token);
  if (key !== k) return;
  // 404 : schema.sql n'a pas encore été relancé, donc pas de suspension possible.
  if (r.status === 404) await setAccess(true);
  else if (r.ok && typeof r.json === 'boolean') await setAccess(r.json);
}
// '' (tout va bien) | 'suspended' | 'stale' (trop longtemps sans vérification) | 'soon' (bientôt)
export function accessState() {
  if (!syncConfig().enabled || !access) return '';
  if (!access.ok) return 'suspended';
  const days = (Date.now() - access.at) / DAY;
  if (days > OFFLINE_DAYS || days < -1) return 'stale'; // < -1 : horloge reculée
  return days > WARN_DAYS ? 'soon' : '';
}
export const ACCESS_TEXT = {
  suspended: 'Abonnement suspendu : vous pouvez lire et sauvegarder vos données, mais pas écrire ni imprimer d’ordonnance.',
  stale: 'Compte non vérifié depuis plus de 7 jours : connectez-vous à internet pour écrire et imprimer. Si vous êtes déjà en ligne, verrouillez puis reconnectez-vous.',
  soon: 'Appareil hors ligne depuis plusieurs jours : connectez-vous à internet bientôt, sinon l’écriture et l’impression seront bloquées.',
};
// Message à afficher si écrire ou imprimer est bloqué, sinon ''.
export const accessBlock = () => (['suspended', 'stale'].includes(accessState()) ? ACCESS_TEXT[accessState()] : '');

let syncing = false;
let again = false;
let syncTimer;
let syncDebounce;

function scheduleSync() {
  if (!syncConfig().enabled) return;
  clearTimeout(syncDebounce);
  syncDebounce = setTimeout(syncNow, 1500);
}

function startSync() {
  clearInterval(syncTimer);
  if (!syncConfig().enabled) return setStatus('off');
  syncNow();
  // Page visible : toutes les 20 s, pour qu'une ordonnance enregistrée ailleurs arrive vite. Cachée : chaque minute.
  let tick = 0;
  syncTimer = setInterval(() => (!document.hidden || ++tick % 3 === 0) && syncNow(), 20000);
}
// Attend une synchronisation complète, mais jamais plus de `ms` : hors ligne, on continue avec ce qu'on a.
export async function syncFresh(ms = 4000) {
  if (!syncConfig().enabled || !navigator.onLine) return;
  const wait = (n) => new Promise((r) => setTimeout(r, n));
  const end = Date.now() + ms;
  const run = async () => {
    while (syncing && Date.now() < end) await wait(50);
    if (Date.now() < end) await syncNow();
  };
  await Promise.race([run(), wait(ms)]);
}
addEventListener('online', () => key && syncNow());
document.addEventListener('visibilitychange', () => !document.hidden && key && syncNow());

export async function syncNow() {
  if (!key || !syncConfig().enabled) return;
  if (syncing) return void (again = true);
  syncing = true;
  setStatus('syncing');
  const k = key;
  try {
    await checkAccess(k);
    if (key !== k) return;
    // 1) Récupérer ce qui a changé sur le serveur
    let lastRev = (await kvGet('lastRev')) || 0;
    let changed = false;
    for (;;) {
      const rows = await api(
        'GET',
        `/rest/v1/records?select=id,updated_at,deleted,data,rev&rev=gt.${lastRev}&order=rev.asc&limit=500`
      );
      for (const r of rows) {
        const local = await recGet(r.id);
        if (local && local.updatedAt >= r.updated_at) continue; // la version locale est plus récente ou identique
        if (r.deleted) {
          mem.delete(r.id);
          await recPut({ id: r.id, updatedAt: r.updated_at, deleted: 1, dirty: 0, enc: '' });
        } else {
          let p;
          try {
            p = await decryptJSON(k, r.data);
          } catch {
            throw new AppError(
              'Le mot de passe a été changé sur un autre appareil. Verrouillez puis reconnectez-vous avec le nouveau mot de passe.'
            );
          }
          mem.set(r.id, { id: r.id, type: p.type, updatedAt: r.updated_at, data: p.data });
          await recPut({ id: r.id, updatedAt: r.updated_at, deleted: 0, dirty: 0, enc: r.data });
        }
        changed = true;
      }
      if (rows.length) await kvSet('lastRev', (lastRev = rows[rows.length - 1].rev));
      if (rows.length < 500) break;
    }
    // 2) Envoyer les modifications locales
    const dirty = (await recAll()).filter((r) => r.dirty);
    for (let i = 0; i < dirty.length; i += 20) {
      const chunk = dirty.slice(i, i + 20);
      await api(
        'POST',
        '/rest/v1/records?on_conflict=user_id,id',
        chunk.map((r) => ({ id: r.id, updated_at: r.updatedAt, deleted: !!r.deleted, data: r.enc }))
      );
      for (const r of chunk) {
        const cur = await recGet(r.id);
        if (cur && cur.updatedAt === r.updatedAt) await recPut({ ...cur, dirty: 0 });
      }
    }
    if (key !== k) return;
    await ensureRecovery(k).catch(() => {}); // facultatif : ne bloque jamais la synchronisation
    if (key !== k) return;
    setStatus('ok');
    if (changed) emit();
  } catch (e) {
    if (key === k)
      setStatus(
        'error',
        e instanceof AppError ? e.message : navigator.onLine ? 'Synchronisation impossible : ' + e.message : 'Hors ligne'
      );
  } finally {
    syncing = false;
    if (again) {
      again = false;
      syncNow();
    }
  }
}

// ---------- Sauvegarde ----------
export function exportData(includeHistory) {
  return {
    app: 'ordonnance',
    version: 1,
    exportedAt: new Date().toISOString(),
    records: [...mem.values()]
      .filter((r) => includeHistory || (r.type !== 'history' && r.type !== 'note'))
      .map(({ id, type, data }) => ({ id, type, data })),
  };
}

export async function importData(json) {
  if (json?.app !== 'ordonnance' || !Array.isArray(json.records)) throw new AppError('Ce fichier n’est pas une sauvegarde valide.');
  const types = ['preset', 'folder', 'history', 'note', 'settings', 'layout', 'scan', 'mydrug'];
  let n = 0;
  for (const r of json.records) {
    if (!r || typeof r.id !== 'string' || !types.includes(r.type)) continue;
    await put(r.type, r.data, r.id);
    n++;
  }
  return n;
}
