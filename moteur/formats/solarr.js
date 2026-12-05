// Lecture du fichier `solarr.csv`, celui que rend une IA à qui l'on a donné le texte de `prompts/texte-ia.txt` avec
// ses propres fichiers (onduleur, autre compteur…) :
//
//   date,production_kwh,soutirage_kwh,injection_kwh
//   2025-08-01T13:00,1.2345,0.0120,0.8000
//
// * date : heure de Paris, début de l'heure (AAAA-MM-JJTHH:00) ; chaque date une seule fois ;
// * valeurs : énergie de l'heure en kWh ; case vide = inconnu (jamais 0) ; une heure absente du fichier est inconnue ;
// * passage à l'heure d'hiver (octobre) : le texte demande d'additionner les deux heures 02:00 en une seule ligne ;
//   elle est répartie moitié-moitié sur les deux heures réelles ;
// * passage à l'heure d'été (mars) : 02:00 n'existe pas ; une ligne 02:00 ce jour-là est ignorée, avec un avertissement.
// Une valeur négative ou non numérique, une date mal formée ou en double : le fichier est refusé (numéro de ligne).

import { HEURE, instant, iso, jour } from "../temps.js";

export const ENTETE = "date,production_kwh,soutirage_kwh,injection_kwh";
export const NOM_FORMAT = "Fichier Solarr";
/** Les colonnes : [rôle dans Solarr, identifiant du compteur, nom affiché, colonne du fichier]. */
export const COLONNES = [
  ["production", "solarr-production", "Production solaire (fichier Solarr)", "production_kwh"],
  ["reseau", "solarr-soutirage", "Consommation depuis le réseau (fichier Solarr)", "soutirage_kwh"],
  ["injection", "solarr-injection", "Injection dans le réseau (fichier Solarr)", "injection_kwh"],
];

const DATE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const NOMBRE = /^(\d+(\.\d*)?|\.\d+)$/;

class ErreurFichier extends Error {}

function valeurCase(texte, ligne, colonne) {
  const x = texte.trim();
  if (x === "") return null;
  if (NOMBRE.test(x)) return Number(x);
  if (/^-/.test(x) && NOMBRE.test(x.slice(1))) throw new ErreurFichier(`ligne ${ligne} : valeur négative (${x}) dans ${colonne}.`);
  throw new ErreurFichier(`ligne ${ligne} : « ${x} » n'est pas un nombre (${colonne}).`);
}

/** null si ce n'est pas un fichier Solarr (en-tête différent) ; sinon {series: [{h0, v} | null ×3, dans l'ordre de
 * COLONNES], messages}. Lève une erreur (message lisible) si le fichier est invalide. */
export function lireSolarr(texte) {
  const lignes = texte.split(/\r?\n/);
  const entete = lignes[0].trim();
  if (entete !== ENTETE) {
    // presque l'en-tête de Solarr (autre séparateur, colonne renommée…) : refusé clairement, sinon une autre lecture
    // (la courbe Enedis accepte « date;nombre ») pourrait le prendre pour ce qu'il n'est pas
    if (/production_kwh|soutirage_kwh|injection_kwh/.test(entete)) {
      throw new ErreurFichier(`ligne 1 : en-tête « ${entete} », attendu exactement « ${ENTETE} » (séparateur virgule).`);
    }
    return null;
  }
  const vues = new Set(), valeurs = new Map(); // instant → [prod, sout, inj]
  const inexistantes = [];
  for (let k = 1; k < lignes.length; k++) {
    const ligne = lignes[k];
    if (!ligne.trim()) continue;
    const no = k + 1;
    const cases = ligne.split(",");
    if (cases.length !== 4) throw new ErreurFichier(`ligne ${no} : 4 colonnes attendues (${ENTETE}), ${cases.length} trouvées.`);
    const d = cases[0].trim();
    const r = DATE.exec(d);
    const [a, m, j, h, mi] = r ? r.slice(1).map(Number) : [];
    const n = r ? jour(a, m, j) : null;
    if (!r || mi !== 0 || h > 23 || m < 1 || m > 12 || iso(n) !== `${r[1]}-${r[2]}-${r[3]}`) {
      throw new ErreurFichier(`ligne ${no} : date « ${d} » mal formée (attendu AAAA-MM-JJTHH:00, heure de Paris).`);
    }
    if (vues.has(d)) throw new ErreurFichier(`ligne ${no} : la date ${d} apparaît deux fois.`);
    vues.add(d);
    const v = cases.slice(1).map((x, i) => valeurCase(x, no, COLONNES[i][3]));
    const ete = instant(n, h * 60, 0), hiver = instant(n, h * 60, 1);
    if (ete === null) { // heure qui n'existe pas (passage à l'heure d'été)
      inexistantes.push(d.replace("T", " "));
      continue;
    }
    if (ete === hiver) valeurs.set(ete, v);
    else { // heure en double (passage à l'heure d'hiver) : la ligne compte pour les deux heures
      const moitie = v.map((x) => (x === null ? null : x / 2));
      valeurs.set(ete, moitie);
      valeurs.set(hiver, moitie);
    }
  }
  const messages = [];
  if (inexistantes.length) {
    messages.push(`${inexistantes.length} ligne(s) à une heure qui n'existe pas (passage à l'heure d'été) ignorée(s) : ${inexistantes.join(", ")}.`);
  }
  if (!valeurs.size) return { series: [null, null, null], messages };
  const instants = [...valeurs.keys()];
  const h0 = Math.min(...instants), n = (Math.max(...instants) - h0) / HEURE + 1;
  const series = COLONNES.map((_, c) => {
    const v = new Array(n).fill(null);
    let mesuree = false;
    for (const [t, x] of valeurs) {
      if (x[c] === null) continue;
      v[(t - h0) / HEURE] = x[c];
      mesuree = true;
    }
    return mesuree ? { h0, v } : null;
  });
  return { series, messages };
}

export { ErreurFichier };
