// Le bilan heure par heure de l'installation : production, injection, achat au réseau, d'après les compteurs déposés
// et leur rôle.
//
// * Plusieurs compteurs pour un même rôle (une prise remplacée par un autre capteur…) : à chaque heure, le Linky
//   d'abord (c'est lui qui est facturé), puis le compteur de Home Assistant le plus récent qui la mesure.
// * Autoconsommation = production − injection (l'injection est mesurée : formule exacte, pas de min() horaire).
//   Consommation = achat au réseau + autoconsommation.
// * Une heure est **complète** quand tous les rôles déposés la mesurent ; seules les heures complètes comptent, et la
//   part qu'elles représentent est toujours affichée. Sans compteur d'injection : production et rendement seulement ;
//   sans achat au réseau : pas d'autoproduction.
// * Le bilan va du premier au dernier jour entier mesuré par tous les rôles, jamais avant la mise en service.

import { HEURE, jourLocal, minuit } from "./temps.js";
import { prixAchat } from "./prix.js";
import { kwcAu, miseEnService } from "./reglages.js";
import { etendue, valeur } from "./series.js";

/** Injection plus grande que la production d'au moins ça (kWh) sur une heure : capteurs différents, arrondis… signalé. */
export const TOLERANCE_INCOHERENCE_KWH = 0.05;

/** Production d'une heure au-delà de laquelle c'est un saut de compteur (kWh par kWc installé) : des panneaux
 * produisent au plus un peu plus que leur puissance crête (froid et soleil), jamais 1,5 fois. */
export const PRODUCTION_MAX_PAR_KWC = 1.5;

export const roleDe = (c, reglages) => reglages.roles[c.id] ?? c.role;

/** La série réduite aux jours [du, au] du réglage (heures hors bornes : non mesurées). */
export function borner(serie, b) {
  if (!serie || !b) return serie;
  const v = serie.v.map((x, i) => {
    const j = jourLocal(serie.h0 + i * HEURE);
    return (b.du !== null && j < b.du) || (b.au !== null && j > b.au) ? null : x;
  });
  return { h0: serie.h0, v };
}

/** Le bilan, ou {erreur}. compteurs : [{id, nom, origine, role, serie}] ; tarifs : grilles et calendriers des
 * contrats EDF (moteur/prix.js), null s'il n'y en a pas. `achat` : prix TTC du kWh acheté, heure par heure. */
export function construire(compteurs, reglages, tarifs = null) {
  const parRole = { production: [], injection: [], reseau: [] };
  for (const c of compteurs) {
    const r = roleDe(c, reglages);
    const serie = borner(c.serie, reglages.bornes?.[c.id]);
    if (r in parRole && serie && etendue(serie)) parRole[r].push({ ...c, serie });
  }
  for (const liste of Object.values(parRole)) {
    liste.sort((a, b) => (b.origine === "linky") - (a.origine === "linky") || b.serie.h0 - a.serie.h0);
  }
  if (!parRole.production.length) return { erreur: "Aucun compteur de production solaire : il en faut au moins un." };
  const roles = Object.keys(parRole).filter((r) => parRole[r].length);
  // période commune à tous les rôles : chaque rôle couvre de son premier à son dernier instant mesuré
  let debut = minuit(miseEnService(reglages.panneaux)), fin = Infinity;
  for (const r of roles) {
    const e = parRole[r].map((c) => etendue(c.serie));
    debut = Math.max(debut, Math.min(...e.map((x) => x[0])));
    fin = Math.min(fin, Math.max(...e.map((x) => x[1])));
  }
  let premier = jourLocal(debut);
  if (minuit(premier) < debut) premier += 1;
  let dernier = jourLocal(fin - 1);
  if (minuit(dernier + 1) > fin) dernier -= 1;
  if (dernier < premier) {
    return { erreur: "Pas une journée entière mesurée à la fois par tous les compteurs (production, injection, réseau), après la mise en service des panneaux." };
  }
  const h0 = minuit(premier);
  const n = (minuit(dernier + 1) - h0) / HEURE;
  const tableau = (r) => {
    const t = new Float64Array(n).fill(NaN);
    const sources = parRole[r];
    if (!sources.length) return t;
    for (let i = 0; i < n; i++) {
      const h = h0 + i * HEURE;
      for (const c of sources) {
        const x = valeur(c.serie, h);
        if (x !== null) { t[i] = x; break; }
      }
    }
    return t;
  };
  const prod = tableau("production"), inj = tableau("injection"), sout = tableau("reseau");
  const avecInj = roles.includes("injection"), avecSout = roles.includes("reseau");
  const complet = new Uint8Array(n), jour = new Int32Array(n);
  let incoherentes = 0, impossibles = 0;
  for (let i = 0; i < n; i++) {
    jour[i] = jourLocal(h0 + i * HEURE);
    // plus que les panneaux ne peuvent produire en une heure : saut du compteur, l'heure n'est pas mesurée
    if (prod[i] > kwcAu(reglages.panneaux, jour[i]) * PRODUCTION_MAX_PAR_KWC) { prod[i] = NaN; impossibles++; }
    complet[i] = !Number.isNaN(prod[i]) && (!avecInj || !Number.isNaN(inj[i])) && (!avecSout || !Number.isNaN(sout[i])) ? 1 : 0;
    if (complet[i] && avecInj && inj[i] > prod[i] + TOLERANCE_INCOHERENCE_KWH) incoherentes++;
  }
  const avertissements = [];
  if (impossibles) avertissements.push(`${impossibles} heure(s) où la production dépasse ce que les panneaux peuvent produire (plus de ${String(PRODUCTION_MAX_PAR_KWC).replace(".", ",")} fois leur puissance en une heure) : saut du compteur, heures mises de côté. Redéposer le fichier de production corrige la lecture.`);
  if (incoherentes) avertissements.push(`${incoherentes} heure(s) où l'injection dépasse la production : capteurs à vérifier (autoconsommation comptée nulle ces heures-là).`);
  const linky = parRole.reseau.find((c) => c.origine === "linky");
  if (linky && parRole.reseau.length > 1) {
    let completees = 0;
    for (let i = 0; i < n; i++) if (valeur(linky.serie, h0 + i * HEURE) === null && !Number.isNaN(sout[i])) completees++;
    if (completees) avertissements.push(`${completees} heure(s) sans courbe du Linky : achat au réseau pris sur le compteur de Home Assistant.`);
  }
  const b = { reglages, h0, n, jour };
  const prix = prixAchat(b, reglages.contrats, tarifs);
  avertissements.push(...prix.avertissements);
  return { reglages, h0, n, prod, inj, sout, achat: prix.achat, complet, jour, roles, avecInj, avecSout, premier_jour: premier, dernier_jour: dernier,
    sources: Object.fromEntries(roles.map((r) => [r, parRole[r].map((c) => c.nom)])), avertissements };
}

/** Indices [i0, i1) des heures des jours debut … fin (inclus). */
export function indices(b, debut, fin) {
  return [Math.max(0, (minuit(debut) - b.h0) / HEURE), Math.min(b.n, (minuit(fin + 1) - b.h0) / HEURE)];
}
