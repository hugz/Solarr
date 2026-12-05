// Prix du kWh acheté au réseau, heure par heure, d'après le contrat d'électricité de chaque période.
//
// * Contrat EDF (offres/<code>.js) : le cadran de chaque demi-heure (heures creuses du compteur, couleur Tempo, jour
//   EJP, week-end…) d'après la définition de l'offre (moteur/offres.js), au prix TTC de la grille en vigueur ce jour-là
//   pour la puissance souscrite (moteur/tarifs.js). Le prix d'une heure est la moyenne de ses deux demi-heures.
// * « Autre fournisseur » : un prix moyen saisi (€/kWh TTC).
// * Abonnement : jamais compté (les panneaux ne le changent pas).
// * Une heure qu'on ne sait pas chiffrer (couleur Tempo pas encore publiée, grille indisponible) prend le prix moyen
//   des heures chiffrées du même contrat ; c'est signalé. Sans aucun prix pour un contrat : 0, signalé aussi.
//
// Rien ici ne lit de fichier : grilles et calendriers arrivent déjà chargés (app/donnees.js, ou les tests).

import { CATALOGUE } from "./catalogue.js";
import { estFerie } from "./calendrier.js";
import { JOURS_SEMAINE, joursInconnus, plagesAu, repartition } from "./offres.js";
import { appliqueeAvant, lireGrille, periode, pourLaPuissance } from "./tarifs.js";
import { HEURE, iso, jour, jourSemaine } from "./temps.js";

export const PUISSANCES = [3, 6, 9, 12, 15, 18, 24, 30, 36];
export const AUTRE = "autre"; // contrat d'un autre fournisseur : prix moyen saisi
export const JOURS_CHOISIS = { lun: "lundi", mer: "mercredi", ven: "vendredi" }; // proposés par Zen Week-End Plus

const fr = (n) => iso(n).split("-").reverse().join("/");

// --- Calendriers --------------------------------------------------------------------------------------------

const DEPUIS_CALCULES = jour(2015, 1, 1);

function calcule(reduit) {
  return { get: (n) => (n < DEPUIS_CALCULES ? undefined : reduit(n) ? "reduit" : "semaine") };
}

/** Les calendriers de jours des offres : `tempo` (Map jour → couleur), `ejp` (Map jour → normal / pointe), et les
 * calendriers calculés `week_end` et `week_end_plus` (jour choisi du contrat). */
export function calendriers({ tempo = new Map(), ejp = new Map() } = {}, jourChoisi = "mer") {
  const choisi = JOURS_SEMAINE.indexOf(jourChoisi || "mer");
  return {
    tempo,
    ejp,
    week_end: calcule((n) => jourSemaine(n) >= 5 || estFerie(n)),
    week_end_plus: calcule((n) => jourSemaine(n) >= 5 || jourSemaine(n) === choisi || estFerie(n)),
  };
}

// --- Contrats -----------------------------------------------------------------------------------------------

/** Le contrat en vigueur le jour n (le premier vaut aussi avant sa date). */
export function contratAu(contrats, n) {
  let c = contrats[0] ?? null;
  for (const x of contrats) if (x.depuis === null || x.depuis <= n) c = x;
  return c;
}

/** Nom d'un contrat pour l'écran : « Tempo 9 kVA », « Autre fournisseur ». */
export function nomContrat(c) {
  if (c.offre === AUTRE) return "Autre fournisseur";
  return `${CATALOGUE.get(c.offre)?.nom ?? c.offre} ${c.puissance_kva} kVA`;
}

/** Puissances dont il faut les grilles. */
export const puissancesDes = (contrats) => [...new Set(contrats.filter((c) => c.offre !== AUTRE).map((c) => c.puissance_kva))].sort((a, b) => a - b);

/**
 * Prix TTC du kWh acheté pour chaque heure du bilan `b` (h0, n, jour). `tarifs` : {sources(offre, kVA) → grille brute
 * ou null, jours: {tempo, ejp}} (null si aucun contrat EDF). Rend {achat: Float64Array, avertissements}.
 */
export function prixAchat(b, contrats, tarifs) {
  const achat = new Float64Array(b.n).fill(NaN);
  const avertissements = [];
  const grilles = new Map(), cals = new Map();
  const grilleDe = (c) => {
    const k = `${c.offre}-${c.puissance_kva}`;
    if (!grilles.has(k)) {
      const brute = tarifs?.sources?.(c.offre, c.puissance_kva);
      const d = brute && pourLaPuissance(brute, c.puissance_kva);
      grilles.set(k, d ? lireGrille(d) : null);
    }
    return grilles.get(k);
  };
  const calDe = (c) => {
    const k = c.jour_choisi || "mer";
    if (!cals.has(k)) cals.set(k, calendriers(tarifs?.jours, k));
    return cals.get(k);
  };
  // par contrat : heures chiffrées (somme, nombre), heures à compléter, jours sans grille ou sans calendrier
  const suivi = new Map(contrats.map((c) => [c, { somme: 0, nb: 0, trous: [], sansPrix: new Set(), inconnus: new Set(), avant: null }]));
  let jourPrec = null, c = null, g = null, p = null, o = null, cal = null, plages = null;
  for (let i = 0; i < b.n; i++) {
    const j = b.jour[i];
    if (j !== jourPrec) {
      jourPrec = j;
      c = contratAu(contrats, j);
      if (c && c.offre !== AUTRE) {
        o = CATALOGUE.get(c.offre);
        g = o ? grilleDe(c) : null;
        p = g ? periode(g, j) : null;
        cal = calDe(c);
        plages = plagesAu(c.heures_creuses, j);
        const avant = g && appliqueeAvant(g, j);
        if (avant && suivi.get(c).avant === null) suivi.get(c).avant = avant;
      }
    }
    if (!c) continue;
    const s = suivi.get(c);
    if (c.offre === AUTRE) {
      achat[i] = c.prix;
    } else if (!o || !p) {
      s.sansPrix.add(j);
    } else {
      const t = b.h0 + i * HEURE;
      const parts = repartition(o, t, cal, plages);
      if (parts === null || parts.some(([x]) => !(x in p.kwh))) {
        for (const x of joursInconnus(o, t, cal)) s.inconnus.add(x);
      } else {
        achat[i] = parts.reduce((somme, [x, part]) => somme + part * p.kwh[x], 0);
      }
    }
    if (Number.isNaN(achat[i])) s.trous.push(i);
    else { s.somme += achat[i]; s.nb++; }
  }
  for (const [ct, s] of suivi) {
    const nom = nomContrat(ct);
    if (s.avant !== null) avertissements.push(`${nom} : prix publiés à partir du ${fr(s.avant)}, appliqués aussi avant cette date.`);
    if (!s.trous.length) continue;
    const moyen = s.nb ? s.somme / s.nb : 0;
    for (const i of s.trous) achat[i] = moyen;
    const jours = [...new Set([...s.sansPrix, ...s.inconnus])].sort((x, y) => x - y);
    const quoi = s.sansPrix.size ? "pas de prix" : CATALOGUE.get(ct.offre)?.calendrier?.inconnu ?? "jour inconnu";
    const periodeTxt = jours.length ? ` (${jours.length} jour(s), du ${fr(jours[0])} au ${fr(jours.at(-1))})` : "";
    avertissements.push(s.nb
      ? `${nom} : ${quoi}${periodeTxt} ; le prix moyen de ce contrat est utilisé pour ces heures.`
      : `${nom} : aucun prix disponible${periodeTxt} (données publiques pas encore téléchargées ?) : économies comptées à 0.`);
  }
  return { achat, avertissements };
}
