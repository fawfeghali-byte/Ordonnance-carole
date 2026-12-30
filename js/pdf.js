// Téléchargements : une ordonnance en PDF (formulaire + texte), un dossier patient en ZIP de PDF.
// Tout est fabriqué sur l'appareil : rien n'est envoyé ailleurs. Copies d'archive, distinctes de l'impression.
import { h } from './util.js';
import { renderPage, isRtl } from './form.js';

const PX_PER_MM = 300 / 25.4; // 300 points par pouce
const bytes = (s) => new TextEncoder().encode(s);

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}

// Lignes telles que le navigateur les a coupées : [début, fin] dans le texte.
function linesOf(node) {
  const range = document.createRange();
  const out = [];
  let top = null;
  for (let i = 0; i < node.data.length; i++) {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const r = range.getBoundingClientRect();
    if (!r.width || !node.data[i].trim()) continue;
    if (top === null || Math.abs(r.top - top) > r.height / 2) out.push([i, i + 1]), (top = r.top);
    else out[out.length - 1][1] = i + 1;
  }
  return out;
}

// Recopie le texte d'une page affichée sur le canevas, au même endroit.
function drawText(ctx, pageEl) {
  const page = pageEl.getBoundingClientRect();
  const k = ctx.canvas.width / page.width;
  const walker = document.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT);
  ctx.fillStyle = '#000';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (let node; (node = walker.nextNode()); ) {
    const css = getComputedStyle(node.parentElement);
    const size = parseFloat(css.fontSize) * k;
    // Souligné : posé sur la case ou sur le morceau de texte.
    let under = false;
    for (let e = node.parentElement; e && e !== pageEl; e = e.parentElement) under ||= getComputedStyle(e).textDecorationLine.includes('underline');
    ctx.font = `${css.fontWeight} ${size}px ${css.fontFamily}`;
    ctx.direction = isRtl(node.data) ? 'rtl' : 'ltr';
    for (const [from, to] of linesOf(node)) {
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, to);
      const r = range.getBoundingClientRect();
      const text = node.data.slice(from, to);
      const m = ctx.measureText(text);
      const up = m.fontBoundingBoxAscent ?? size * 0.905;
      const down = m.fontBoundingBoxDescent ?? size * 0.212;
      const x = (r.left - page.left) * k;
      const y = ((r.top + r.bottom) / 2 - page.top) * k + (up - down) / 2;
      ctx.fillText(text, x, y);
      if (under) ctx.fillRect(x, y + size * 0.1, r.width * k, size * 0.07);
    }
  }
}

// PDF minimal : une image par page, aux dimensions exactes du formulaire.
function buildPdf(images, wMm, hMm) {
  const pt = (mm) => ((mm * 72) / 25.4).toFixed(2);
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (x) => {
    const b = typeof x === 'string' ? bytes(x) : x;
    parts.push(b);
    length += b.length;
  };
  const obj = (n, dict, stream) => {
    offsets[n] = length;
    push(`${n} 0 obj\n${dict}\n`);
    if (stream) push('stream\n'), push(stream), push('\nendstream\n');
    push('endobj\n');
  };
  push('%PDF-1.4\n');
  push(new Uint8Array([37, 226, 227, 207, 211, 10])); // signale un fichier binaire
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  images.forEach((im, i) => {
    const n = 3 + i * 3;
    const draw = bytes(`q ${pt(wMm)} 0 0 ${pt(hMm)} 0 0 cm /Im Do Q`);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(wMm)} ${pt(hMm)}] /Resources << /XObject << /Im ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>`, draw);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>`, im.data);
  });
  const xref = length;
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n` + offsets.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

// pages : résultat de splitPages. Renvoie le PDF (Blob), une page par formulaire.
export async function pagesToPdf(layout, settings, pages, scan) {
  const back = scan ? await loadImage(scan) : null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(layout.page.w * PX_PER_MM);
  canvas.height = Math.round(layout.page.h * PX_PER_MM);
  const ctx = canvas.getContext('2d');
  // Hors de l'écran, mais mis en page : on y lit la position exacte de chaque texte.
  const host = h('div', { 'aria-hidden': 'true', style: { position: 'fixed', left: '-10000px', top: '0', pointerEvents: 'none' } });
  document.body.append(host);
  try {
    const images = [];
    for (const p of pages) {
      const { el } = renderPage(layout, settings, p);
      host.replaceChildren(el);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (back) ctx.drawImage(back, 0, 0, canvas.width, canvas.height);
      drawText(ctx, el);
      const jpg = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
      if (!jpg) throw new Error('canvas');
      images.push({ w: canvas.width, h: canvas.height, data: new Uint8Array(await jpg.arrayBuffer()) });
    }
    return buildPdf(images, layout.page.w, layout.page.h);
  } finally {
    host.remove();
    canvas.width = canvas.height = 0; // libère la mémoire (iPad, iPhone)
  }
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(data) {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ZIP sans compression (les PDF le sont déjà). files : [{ name, blob }].
export async function zip(files) {
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const le = (...v) => Uint8Array.from(v.flatMap(([n, size]) => Array.from({ length: size }, (_, i) => (n >>> (8 * i)) & 255)));
  const parts = [];
  const central = [];
  let at = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const name = bytes(f.name);
    // Version 2.0, noms en UTF-8 (accents, arabe), sans compression.
    const common = [[20, 2], [0x800, 2], [0, 2], [time, 2], [date, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]];
    const head = le([0x04034b50, 4], ...common);
    parts.push(head, name, data);
    central.push(le([0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), name);
    at += head.length + name.length + data.length;
  }
  const size = central.reduce((s, x) => s + x.length, 0);
  return new Blob([...parts, ...central, le([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2])], { type: 'application/zip' });
}

// Nom accepté par Windows, Mac, iPad et téléphones.
export const safeName = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f\u200e\u200f\u202a-\u202e]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '').slice(0, 100).trim();
