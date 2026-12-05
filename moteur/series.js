// Séries horaires : l'énergie de chaque heure (kWh) mesurée par un compteur. Une série = {h0, v} : h0 = début de la
// première heure (instant UTC, ms), v[i] = énergie de l'heure h0 + i heures, ou null si l'heure n'est pas mesurée
// (0 = mesurée, sans mouvement). C'est tout ce qui est gardé d'un fichier déposé.
//
// Relevés d'un compteur cumulé de Home Assistant → énergie par heure (mêmes règles que l'app d'origine) :
// * une ligne à l'heure pile (statistiques long terme) donne l'index à cet instant : l'énergie depuis la ligne
//   précédente a été consommée dans l'heure qui précède ; une autre ligne (historique brut, environ une par minute) :
//   dans la minute qui précède ;
// * si l'énergie est trop grande pour tenir dans cette dernière heure (ou minute), HA n'a pas enregistré pendant un
//   moment : elle est étalée régulièrement sur tout l'intervalle ; trop grande même pour tout l'intervalle (plus de
//   1,5 fois le débit maximal plausible), c'est un saut d'index (premier index d'un compteur, valeur aberrante) :
//   ignoré et signalé ;
// * une baisse minime (bruit) est ignorée ; une vraie baisse est une remise à zéro du compteur ;
// * la mesure couvre du premier au dernier relevé ; un compteur immobile depuis (injection la nuit) n'a plus de ligne :
//   sa mesure reste valable jusqu'au moment de l'export (`finExport`, 24 h au plus après son dernier relevé).

import { HEURE, MINUTE } from "./temps.js";

export const TOLERANCE_RECUL_KWH = 0.05;

const versHeure = (t) => Math.floor(t / HEURE) * HEURE;

/** Débit maximal plausible (kWh par heure) d'un compteur, d'après ses propres relevés : sert seulement à reconnaître
 * un trou d'enregistrement de HA. Débit élevé mais pas exceptionnel (99,5e centile des relevés espacés d'une heure
 * au plus), avec une marge de 50 % ; 12 kWh/h faute de relevés. */
export function debitMax(releves) {
  const debits = [];
  for (let i = 1; i < releves.length; i++) {
    const dt = (releves[i][0] - releves[i - 1][0]) / HEURE;
    const de = releves[i][1] - releves[i - 1][1];
    if (dt > 0 && dt <= 1 && de > 0) debits.push(de / Math.max(dt, 1 / 60));
  }
  if (debits.length < 20) return 12;
  debits.sort((a, b) => a - b);
  return Math.max(0.5, debits[Math.floor(debits.length * 0.995)] * 1.5);
}

/** {serie, anomalies} d'après les relevés [[instant UTC, index kWh], …] triés. */
export function relevesVersSerie(releves, { nom = "compteur", finExport = null, max = null } = {}) {
  const anomalies = [];
  if (!releves.length) return { serie: null, anomalies };
  const maxH = max ?? debitMax(releves);
  const energie = new Map();
  const ajouter = (h, x) => energie.set(h, (energie.get(h) ?? 0) + x);
  const repartir = (debut, fin, kwh) => {
    const duree = fin - debut;
    if (duree <= 0) { ajouter(versHeure(fin - 1), kwh); return; }
    for (let t = debut; t < fin;) {
      const h = versHeure(t);
      const suivant = Math.min(h + HEURE, fin);
      ajouter(h, (kwh * (suivant - t)) / duree);
      t = suivant;
    }
  };
  let reference = releves[0][1];
  let tPrec = releves[0][0];
  for (let i = 1; i < releves.length; i++) {
    const [t, valeur] = releves[i];
    if (t === tPrec) { reference = Math.max(reference, valeur); continue; }
    let delta = valeur - reference;
    if (delta < 0) {
      if (-delta <= TOLERANCE_RECUL_KWH) { tPrec = t; continue; } // bruit : l'index précédent reste la référence
      anomalies.push(`${nom} : remise à zéro le ${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`);
      delta = valeur;
    }
    if (delta > 0) {
      const fenetre = Math.min(t % HEURE === 0 ? HEURE : MINUTE, t - tPrec);
      if (delta <= (maxH * fenetre) / HEURE + 1e-9) repartir(t - fenetre, t, delta);
      else if (delta > ((maxH * (t - tPrec)) / HEURE) * 1.5 + 0.01) {
        // impossible à produire dans le temps écoulé (premier index d'un compteur, valeur aberrante) : pas de l'énergie
        anomalies.push(`${nom} : saut de ${delta.toFixed(2)} kWh le ${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC, ignoré (valeur aberrante ou index de départ du compteur)`);
      } else {
        repartir(tPrec, t, delta);
      }
    }
    reference = valeur;
    tPrec = t;
  }
  const debut = releves[0][0];
  let fin = releves.at(-1)[0];
  if (finExport !== null && finExport > fin && finExport <= fin + 24 * HEURE) fin = finExport;
  // heure couverte : au moins une partie de l'heure entre le premier et le dernier relevé
  const h0 = versHeure(debut);
  const n = Math.max(0, Math.ceil(fin / HEURE) - h0 / HEURE);
  const v = new Array(n);
  for (let i = 0; i < n; i++) v[i] = energie.get(h0 + i * HEURE) ?? 0;
  return { serie: n ? { h0, v } : null, anomalies };
}

/** La courbe de 30 minutes du Linky ([[fin de demi-heure, W], …]) en série horaire. Une heure = ses deux
 * demi-heures ; une seule connue compte double ; aucune : heure manquante. */
export function courbeVersSerie(points) {
  if (!points.length) return null;
  const energie = new Map(), demi = new Map();
  for (const [fin, w] of points) {
    const h = versHeure(fin - 1000);
    energie.set(h, (energie.get(h) ?? 0) + (w * 0.5) / 1000);
    demi.set(h, (demi.get(h) ?? 0) + 1);
  }
  const heures = [...energie.keys()].sort((a, b) => a - b);
  const h0 = heures[0];
  const v = new Array((heures.at(-1) - h0) / HEURE + 1).fill(null);
  for (const h of heures) v[(h - h0) / HEURE] = energie.get(h) * (demi.get(h) === 1 ? 2 : 1);
  return { h0, v };
}

export const finDe = (s) => s.h0 + s.v.length * HEURE;

/** Énergie de l'heure qui commence à h (null : pas mesurée). */
export function valeur(s, h) {
  const i = (h - s.h0) / HEURE;
  return i >= 0 && i < s.v.length ? s.v[i] : null;
}

/** Deux séries d'un même compteur (deux exports qui se chevauchent) : sur une heure vue des deux côtés, la plus
 * grande valeur (une heure au bord d'un export n'est vue qu'en partie, jamais en trop). */
export function fusionner(a, b) {
  if (!a) return b;
  if (!b) return a;
  const h0 = Math.min(a.h0, b.h0);
  const n = (Math.max(finDe(a), finDe(b)) - h0) / HEURE;
  const v = new Array(n);
  for (let i = 0; i < n; i++) {
    const h = h0 + i * HEURE;
    const x = valeur(a, h), y = valeur(b, h);
    v[i] = x === null ? y : y === null ? x : Math.max(x, y);
  }
  return { h0, v };
}

/** Premier et dernier instant mesurés (début de la première heure non nulle, fin de la dernière). */
export function etendue(s) {
  let i = 0, j = s.v.length - 1;
  while (i <= j && s.v[i] === null) i++;
  while (j >= i && s.v[j] === null) j--;
  return i > j ? null : [s.h0 + i * HEURE, s.h0 + (j + 1) * HEURE];
}

/** En texte compact pour le stockage du navigateur : au centième de Wh, null pour une heure non mesurée. */
export function serieEnTexte(s) {
  return { h0: s.h0, v: s.v.map((x) => (x === null ? null : Math.round(x * 1e5) / 1e5)) };
}
