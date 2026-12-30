# Cursive — project notes for Claude

Read this first in any new session. User-facing details live in `README.md`.

## What this is
Private web app for doctors in Lebanon (first customer: an endocrinologist) to fill in and print the official unified
prescription form (Ordonnance Médicale, 151 × 182 mm, 3-part carbon set). It prints **only the
doctor's text** onto the pre-printed, serial-numbered form. Plain HTML/CSS/JS, no build step.
Interface in French and English.

## Where things run
- **GitHub:** `fawfeghali-byte/Ordonnance-carole`. Work happens on
  `claude/lebanon-prescription-app-5sfiya`; **also push the same commits to `main`**
  (`git push origin HEAD:main`) — the user asked for main to be kept in sync.
- **Hosting:** Cloudflare (Worker `cursive-medical`, renamed by the user in the dashboard; no wrangler file in the repo).
  The repo root is published as is: `.assetsignore` keeps the notes, docs, SQL and scripts off the site.
- **Sync:** Supabase project configured in `config.js` (URL + publishable key, not secret).
  Records are encrypted in the browser with a fixed data key that the password opens (`account.wrap`).
  The user chose e-mail-only password recovery, so that key is also stored in the Supabase table
  `recovery` (no longer end-to-end: don't claim it is). Never let a reset or password change proceed
  when that key is unavailable. The user does not want a "reset this device" button; signing in with
  another account replaces the local one, with a warning if changes are unsynced.
  Needs in Supabase: updated `schema.sql`, custom SMTP, `email-code.html` template (README).
  One shared site and Supabase project for all doctors (user's decision; the domain will change later).
  Sign-ups only for addresses in the table `invitations` (trigger `invited_only`); each account sees only its
  own rows. A device must never re-create a deleted account by itself (`ensureSession`).
  Suspending an unpaid doctor: `invitations.active = false` (function `account_active`, checked at every sync,
  `accessState` in `js/store.js`). It blocks writing and printing, never reading or backup; a device that
  could not check for 7 days is blocked too (user's decision). Before the SQL is run (404), nobody is blocked.
  Free plan: the project pauses after about a week without use; it must be restored from the
  Supabase dashboard (a keep-alive job was offered, not set up).
- **Pending:** the user deletes the old test account, creates a personal account used as a demo (invented
  patients only), then invites the first doctor. Keep "Créer mon accès" visible for invited doctors.

## Printer (calibrated 24/12/2026, see README "Printer setup")
- Epson LQ-350 (24-pin dot-matrix) by USB on the doctor's **Mac mini**; macOS driver
  **"Epson 24-Pin Series"** (Epson offers no LQ-350 driver for macOS Tahoe; Gutenprint not needed).
  Phones/iPads cannot print to it (no AirPrint).
- Mac custom paper size **"ordonnance"**: 151 × 182 mm, margins 0. Scale 100%,
  headers/footers off, margins None where offered. Any browser: the user prints fine from Safari, so don't
  insist on Chrome; keep to the browser used for the test prints.
- Printer: left paper guide at **+1**, thickness lever **2** for real forms (−1/0 for plain paper),
  paper lever on single sheets, one set at a time, top edge first, against the left guide.
- App: Réglages › Imprimante = Matricielle (default for every new account), Texte en gras on. Calibration décalage **0 ; -6 mm**.
- The measured per-box print positions are the defaults in `js/defaults.js` (`PRINT_POSITIONS`,
  offset dy −6) for every new account and for Calibration › Réinitialiser.

## Design decisions to keep
- Previews (editor, history, thumbnails) use `FORM_LAYOUT` positions on the drawn form
  (`store.previewLayout()`); calibration offsets apply **only** to printing and the calibration
  screen.
- A large leftward offset cuts off the left-column fields: fix horizontal shifts by moving the
  printer's paper guide, not with a negative global offset.
- The test print's frame and crosses follow the calibration offset.
- The calibration screen shows positions relative to the measured reference (`PRINT_POSITIONS`,
  `REF_OFFSET` dy −6): at the reference every box sits exactly on the drawn form and the global
  offset reads "0 ; 0". Stored/printed values stay the real ones (e.g. offset −6, L'assurance X 13).
- History is a file explorer: one folder per patient, prints are files; Edit updates the same
  entry, Renew creates a new one; after printing the app returns home (or to the patient folder
  when started from History).
- "Mes médicaments" entries are unique (no duplicates); the drug list (`data/drugs-moph.json`,
  MOPH National Drugs Database) refreshes itself on each device — regenerate with
  `node scripts/update-drugs.mjs`.
- After printing, the app asks Enregistrer / Ne pas enregistrer / Revenir à l'ordonnance (setting
  Réglages › Imprimante › « Après l'impression », `afterPrint: 'ask' | 'save'`). Nothing is saved before
  that answer; Edit + « Ne pas enregistrer » keeps the old version.
- « Enregistrer sans imprimer » stores the ordonnance with `data.toPrint` (absent = printed): the doctor saves,
  the secretary prints from another computer signed in to the same account. Such entries are listed in
  « À imprimer » on top of the history, with a count on the tab. `reprint` syncs before printing (latest
  version, already printed elsewhere?) and asks whether it printed. Visible pages sync every 20 s for this.
- « Durée d'arrêt de travail » and « Durée estimée du traitement » (`DURATIONS` in `js/defaults.js`): two lines each,
  a word in the 1st box, 2nd box always empty, then day/month/year (user's choice). The former single free text
  (`legacy` fields) still prints for old records; saved calibrations get the new boxes through `withDurations`.
  Dates are never stored in a template nor carried over by Renew. Print positions are estimated, not yet measured.
- Downloads (`js/pdf.js`, no library, made on the device): an ordonnance = PDF with the drawn form (image, 300 dpi,
  `previewLayout` positions), a patient folder = ZIP of those PDFs. Never includes the patient notes. Allowed for a
  suspended doctor (reading). To print on the official form, always use Imprimer, not this PDF.
- Per-box styling (`js/style.js`): bold, underline, font, size, left/centre/right. Order: the ordonnance or
  template (`doc.styles[fieldId]`, `med.styles[drug|dose|freq|duration]`, `med.styles.line.a` for the position
  of a whole medication line), then `settings.styles`, then the general settings. All text stays bold by
  default (user's choice, for the carbon copies). An unstyled ordonnance must print exactly as before.
- Patient notes: dated records of type `note` matched to a patient by normalised name + date of
  birth (`js/patients.js`), shown in the patient folder; notes marked important also show as a
  banner while writing an ordonnance for that patient. Never printed; in backups only with patient data.
- Look (chosen by the user from options): palette « Cèdre » (deep green `#1f6246`, tokens in `:root` of
  `css/app.css`), flat colours — no gradients, glows or coloured strips on cards.
- Settings are rows (`.setting`): name left, control right, same width and height; on/off choices are
  switches (`.switch`). Drop-downs need `appearance: none` or Safari ignores their styling.
- No app name in the header: the logo alone, and it is the Home button (asks before leaving unsaved
  work, `confirmLeave`). Login page and browser tab say « Cursive », the product name the user chose
  (after « Ordonnance », judged tacky, and « Espace médecin »). The user plans to sell it to other doctors;
  no doctor's name may appear anywhere in the site or its files.
- Logo (chosen by the user): a heartbeat turning into handwriting, white line on a green tile (SVG in
  `js/icons.js`; `assets/logo.svg` is the browser-tab version with a thicker line; `favicon.ico` and
  `assets/logo-96.png` are the same for Safari; `assets/logo-180.png` is
  the iPad/iPhone home-screen icon). Earlier logos, no longer used: cedar, capsule.

## Caching
`_headers` sets `Cache-Control: no-cache` on every file so browsers (iPad Safari especially) revalidate
and pick up new versions; the stylesheet link in `index.html` also carries a `?v=` version — bump it when
CSS changes.

## Testing
No test suite in the repo. Changes were checked with ad-hoc Playwright scripts against
`python3 -m http.server`, routing `config.js` to an empty config and aborting `*.supabase.co`
so tests never touch the real sync project.
