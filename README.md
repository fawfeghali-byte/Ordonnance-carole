# Cursive

Private web app for doctors in Lebanon to fill in and print the official
unified medical prescription (Ordonnance Médicale / الوصفة الطبية الموحدة) from
reusable presets.

The app never reprints the form. It prints **only the doctor's text**, positioned
in millimetres so it lands in the boxes of the blank, serial-numbered official
form fed into the printer. The pharmacist/laboratory section is never touched.

The interface is in French or English. No build step, no dependencies: plain HTML/CSS/JS.

## What it does

- **Presets ("modèles")** – create, edit, duplicate, rename, move, delete; folders,
  search, pinned favourites. More than 7 medications → warning and split onto a
  second form.
- **Daily flow** – pick a preset → type name / date of birth / insurer (today's
  date is filled in) → *Imprimer*. Changes stay on this ordonnance unless you
  click *Enregistrer dans le modèle*.
- **Live preview** – text over the scan of the form, exactly where it will print.
  Long text shrinks slightly, then a warning appears.
- **Medication autocomplete** – 4,988 products from the Ministry of Public
  Health's *Lebanon National Drugs Database*, with strength, form and **B**rand /
  **G**eneric flag, plus a personal list with usual dosage. The list updates itself
  on every device when a new version is published.
- **Printing** – impact (one pass on the full set) or inkjet/laser (1–3 copies,
  one per separated sheet). Page size = the form, zero margins, black text.
- **Calibration** – page size, global nudge, drag or type each field's position,
  scan as background, test print with guide lines on plain paper.
- **History as a file explorer** – one folder per patient (homonyms split by date
  of birth), each printed ordonnance a file with a thumbnail; breadcrumb, grid or
  list view, sorting, a Recent row and a ⋯ menu. Opening a file shows the preview
  with *Modifier*, *Renouveler* (dated today) and *Ré-imprimer* (identical).
  Typing a patient's name in a new ordonnance suggests known patients and fills in
  date of birth and insurer.
- **Backup** – export/import everything in one file.

## First-time setup

1. Open the app and choose *Créer mon accès* (e-mail + password, 10+ characters).
2. *Réglages › Calibration*:
   - the page size is preset to 151 × 182 mm; change it if your forms differ;
   - check each box against the scan and drag it if needed, then *Enregistrer*.
3. *Imprimer un test* on plain paper, hold it against a real form in front of a
   window, and use the global offset arrows until it lines up.
4. In the browser's print dialog, once: margins **None**, scale **100 %**,
   **Headers and footers off**, paper size = the form.

> The preview background is `assets/formulaire.svg`, a clean redrawing of the form
> (regenerate it with `python3 scripts/build-form-svg.py`). It is never printed, and
> the serial number, seal, fiscal stamp and doctor's stamp are left as empty
> placeholders. Positions were taken from a phone photo of a 151 × 182 mm form, so
> expect a few millimetres of error until a test print has been checked against a
> real form.

## Printer setup (calibrated 24/12/2026)

Epson LQ-350 (24-pin dot-matrix) on the Mac mini, connected by USB (USB 2.0 A-to-B cable).

| Setting | Value |
| --- | --- |
| macOS driver | **Epson 24-Pin Series** (built into macOS; Epson has no LQ-350 driver for macOS Tahoe) |
| Paper size (Mac custom size) | **ordonnance**: 151 × 182 mm, margins **0 / 0 / 0 / 0** |
| Browser | any; always the one used for the test prints (if the page comes out smaller, check the scale or try another) |
| Print window | paper size **ordonnance**, margins **None**, scale **100%**, headers and footers **off** |
| Left paper guide on the printer | **+1** on its scale |
| App › Réglages › Calibration › décalage | **0 ; -6 mm** (now the default for every new account) |
| App › Réglages › Imprimante | **Matricielle (à impact)**, **Texte en gras** on |
| Paper thickness lever | **2** for real 3-part ordonnances, **-1 / 0** for plain-paper tests |
| Paper lever | single sheets (not tractor) |

How it was measured: printed the calibration test on plain A4 against the left guide; the vertical
line must be **15.1 cm** from the paper's left edge and the horizontal line **18.2 cm** from its top,
and a "Médicament" box **7.5 cm** wide. Each box was then adjusted on a real ordonnance; those
positions are the defaults in `js/defaults.js` (`PRINT_POSITIONS`), used for new accounts and by
Calibration › Réinitialiser. Feed every form the same way: one set at a time, straight,
against the left guide, top edge first. Don't touch the printer's Micro Adjust buttons.

## Security

- Every record is encrypted (AES-256-GCM) in the browser, on the device and before
  upload. The data key is fixed; the password (PBKDF2-SHA-256, 600,000 rounds) opens it.
- **Forgotten password:** a one-time code is e-mailed, then a new password is chosen.
  To make this possible the data key is stored in the Supabase table `recovery`, readable
  only by the signed-in account. Consequence (accepted by the owner): whoever controls the
  doctor's mailbox or the Supabase project can read the data. Protect both with a strong
  password and two-step verification.
- Auto-lock after inactivity (10 min by default), manual lock button.
- Export a backup regularly. Backup files are *not* encrypted. In local mode (no sync) a
  forgotten password cannot be recovered.
- The app must be served over **HTTPS** (browsers refuse to encrypt otherwise).

## Hosting

Any static host works (Cloudflare Pages, Netlify, Vercel, GitHub Pages): publish
the repository root as-is. To try it locally:

```
python3 -m http.server 8000      # then open http://localhost:8000
```

Without sync configured, the app runs in local mode: data stays encrypted on that
one device.

## Saving without printing

*Enregistrer sans imprimer* keeps the ordonnance in the history, marked *À imprimer*. On another
computer signed in to the same account (the secretary's, for example) it appears within about
20 seconds, with a count on the *Historique* tab: *Imprimer*, then confirm that it printed.

## Downloading

*Historique* › *Télécharger* saves one ordonnance as a PDF (with the form); on a patient's folder it saves a
ZIP with one PDF per ordonnance. The files are not encrypted, and patient notes are not included.

## Styling the text

While writing, click a box: a bar offers bold, underline, left/centre/right, font and size
(also Ctrl/⌘ + B and U). *Normal* removes the styling. Styles are kept in the ordonnance, its
renewals and the templates. *Réglages › Mise en forme par case* sets them for every ordonnance.
On a medication line the position applies to the whole line. Text too big for its box is reduced to fit.

## Sync across devices, by invitation only

Sync uses a free [Supabase](https://supabase.com) project that stores the encrypted records.

1. Create a Supabase project (EU region recommended).
2. *SQL Editor* → paste all of `supabase/schema.sql` → *Run*. This creates the
   tables and a lock that refuses any sign-up from an address that is not invited.
3. *Authentication › Sign In / Providers*: **Allow new users to sign up** on,
   **Confirm email** off.
4. *Project Settings › API*: copy the **Project URL** and the **anon / publishable
   key** into `config.js`, commit, and let the host redeploy. (Sync is configured
   only there; the app has no sync settings screen.)
5. Invite each doctor: *Table Editor › invitations › Insert row*, type the e-mail, save.
   The doctor then opens the app and chooses *Créer mon accès* with that address.
6. To suspend a doctor (unpaid), set `active` to `false` on their row in *invitations*; `true`
   restores everything. Nothing is erased. Their devices stop writing and printing at the next sync
   (about a minute when online), and after 7 days if kept offline; reading and backup still work.
   To remove a doctor for good, delete the user in *Authentication › Users* (this erases their
   online data) and their row in *invitations*.
7. On the other devices, open the app and sign in with the same e-mail and password.

Each account reads only its own rows (row-level security) and has its own encryption key.
The owner of the Supabase project can technically reach every doctor's key and data.

### Forgotten password e-mails

1. *SQL Editor*: run `supabase/schema.sql` (safe to run again on an existing project).
2. *Authentication › Emails › SMTP Settings*: turn on custom SMTP. Supabase's built-in sender
   only delivers to members of the Supabase organisation, about 2 e-mails per hour. With Gmail:
   host `smtp.gmail.com`, port `465`, the Gmail address as user and sender, and a Google
   *app password* (needs two-step verification) as password.
3. *Authentication › Emails › Templates › Reset password*: subject `Votre code`, body = all of
   `supabase/email-code.html` (it contains `{{ .Token }}`, the code).
4. Open the app once on a device that is already signed in. *Réglages › Sécurité* shows a
   warning only if recovery is not active on the server.

The interface language (Français / English) is switched from the login page or the
top bar and is remembered per device.

If you self-host Supabase on another domain, add it to `connect-src` in the
`Content-Security-Policy` tag of `index.html`.

## Updating the drug list

```
node scripts/update-drugs.mjs    # rewrites data/drugs-moph.json from moph.gov.lb
```

Commit and redeploy: each device picks up the new list by itself the next time the app is opened.

## Project layout

| Path | Purpose |
| --- | --- |
| `index.html`, `css/app.css` | Page, design system (colours, type, animations), print rules |
| `js/icons.js`, `assets/logo.svg` | SVG icons and the app logo |
| `assets/fonts/` | Self-hosted Figtree and Noto Sans Arabic (SIL Open Font License) |
| `config.js` | Sync settings |
| `js/defaults.js` | Default field positions (mm) and print settings |
| `assets/formulaire.svg`, `scripts/build-form-svg.py` | Redrawn form used as preview background (never printed) |
| `js/form.js` | Renders the form for preview, calibration and print |
| `js/editor.js` | Ordonnance / preset editor |
| `js/views.js` | Login, presets, history, drugs, settings, calibration |
| `js/store.js`, `js/crypto.js` | Encrypted storage and sync |
| `js/i18n.js` | English translations of the French interface |
| `js/drugs.js`, `data/drugs-moph.json` | Autocomplete and the Ministry list |
| `supabase/schema.sql` | Sync and recovery tables with row-level security |
| `supabase/email-code.html` | Text of the forgotten-password e-mail |
