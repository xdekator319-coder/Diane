/**
 * Génère les icônes PWA de Diane (SVG + PNG) sans dépendance externe :
 * rastérisation par fonctions de distance (sur-échantillonnage 4×4) et encodeur PNG minimal (zlib natif).
 *
 * Usage : npm run icones -w @diane/web   (les fichiers produits sont versionnés dans public/icons/)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const dossier = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(dossier, { recursive: true });

// Palette (cohérente avec globals.css)
const FOND = [15, 95, 102]; // bleu-vert profond #0f5f66
const FOND_CLAIR = [26, 122, 128]; // dégradé léger vers le haut
const LETTRE = [255, 250, 242]; // blanc chaud
const ACCENT = [240, 176, 84]; // ambre chaleureux

// Géométrie du « D » (coordonnées normalisées 0..1, avant mise à l'échelle)
const D = { gauche: 0.3, haut: 0.25, bas: 0.75, centreX: 0.47, epaisseur: 0.095 };
const R = (D.bas - D.haut) / 2;
const CY = (D.haut + D.bas) / 2;

function dansD(x, y, retrait) {
  const g = D.gauche + retrait;
  const h = D.haut + retrait;
  const b = D.bas - retrait;
  const r = R - retrait;
  if (y < h || y > b || x < g) return false;
  if (x <= D.centreX) return true;
  const dx = x - D.centreX;
  const dy = y - CY;
  return dx * dx + dy * dy <= r * r;
}

/** Couleur d'un point (u, v) dans [0,1]², ou null (transparent). */
function couleur(u, v, { masquable }) {
  // Fond : carré arrondi (icône standard) ou plein cadre (masquable)
  if (!masquable) {
    const rayon = 0.22;
    const cx = Math.min(Math.max(u, rayon), 1 - rayon);
    const cy = Math.min(Math.max(v, rayon), 1 - rayon);
    if ((u - cx) ** 2 + (v - cy) ** 2 > rayon * rayon) return null;
  }
  // Zone de sécurité du masquable : le logo est réduit à 72 %
  const echelle = masquable ? 0.72 : 1;
  const x = (u - 0.5) / echelle + 0.5;
  const y = (v - 0.5) / echelle + 0.5;

  if (dansD(x, y, 0) && !dansD(x, y, D.epaisseur)) return LETTRE;
  // Point d'accent ambre (chaleur) en bas à droite du D
  const ax = 0.71;
  const ay = 0.7;
  if ((x - ax) ** 2 + (y - ay) ** 2 <= 0.048 ** 2) return ACCENT;

  const t = v; // dégradé vertical
  return FOND_CLAIR.map((c, i) => Math.round(c + (FOND[i] - c) * t));
}

function rasteriser(taille, options) {
  const ss = 4;
  const donnees = Buffer.alloc(taille * (taille * 4 + 1));
  for (let py = 0; py < taille; py++) {
    const ligne = py * (taille * 4 + 1);
    donnees[ligne] = 0; // filtre « None »
    for (let px = 0; px < taille; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = couleur((px + (sx + 0.5) / ss) / taille, (py + (sy + 0.5) / ss) / taille, options);
          if (!c) continue;
          r += c[0];
          g += c[1];
          b += c[2];
          a += 1;
        }
      }
      const o = ligne + 1 + px * 4;
      if (a > 0) {
        donnees[o] = Math.round(r / a);
        donnees[o + 1] = Math.round(g / a);
        donnees[o + 2] = Math.round(b / a);
      }
      donnees[o + 3] = Math.round((a / (ss * ss)) * 255);
    }
  }
  return donnees;
}

// --- Encodeur PNG minimal -------------------------------------------------
const TABLE_CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const octet of buf) c = TABLE_CRC[(c ^ octet) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function bloc(type, contenu) {
  const longueur = Buffer.alloc(4);
  longueur.writeUInt32BE(contenu.length);
  const typeEtContenu = Buffer.concat([Buffer.from(type, 'ascii'), contenu]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeEtContenu));
  return Buffer.concat([longueur, typeEtContenu, crc]);
}
function png(taille, donnees) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(taille, 0);
  ihdr.writeUInt32BE(taille, 4);
  ihdr[8] = 8; // profondeur
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloc('IHDR', ihdr),
    bloc('IDAT', deflateSync(donnees, { level: 9 })),
    bloc('IEND', Buffer.alloc(0)),
  ]);
}

// --- SVG ----------------------------------------------------------------------
function svg() {
  const f = (n) => Number(n.toFixed(4)) * 512;
  const e = D.epaisseur;
  const contour = (retrait) => {
    const g = f(D.gauche + retrait);
    const h = f(D.haut + retrait);
    const b = f(D.bas - retrait);
    const c = f(D.centreX);
    const r = f(R - retrait);
    return `M${g} ${h}H${c}A${r} ${r} 0 0 1 ${c} ${b}H${g}Z`;
  };
  const hex = (c) => `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Diane">
  <defs>
    <linearGradient id="fond" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${hex(FOND_CLAIR)}"/>
      <stop offset="1" stop-color="${hex(FOND)}"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="${f(0.22)}" fill="url(#fond)"/>
  <path fill="${hex(LETTRE)}" fill-rule="evenodd" d="${contour(0)}${contour(e)}"/>
  <circle cx="${f(0.71)}" cy="${f(0.7)}" r="${f(0.048)}" fill="${hex(ACCENT)}"/>
</svg>
`;
}

const sorties = [
  { nom: 'icon-192.png', taille: 192, masquable: false },
  { nom: 'icon-512.png', taille: 512, masquable: false },
  { nom: 'icon-maskable-512.png', taille: 512, masquable: true },
  { nom: 'icon-maskable-192.png', taille: 192, masquable: true },
  { nom: 'apple-touch-icon.png', taille: 180, masquable: true },
  { nom: 'favicon-32.png', taille: 32, masquable: false },
];

for (const s of sorties) {
  writeFileSync(join(dossier, s.nom), png(s.taille, rasteriser(s.taille, s)));
  console.log(`✔ ${s.nom}`);
}
writeFileSync(join(dossier, 'icon.svg'), svg());
console.log('✔ icon.svg');
