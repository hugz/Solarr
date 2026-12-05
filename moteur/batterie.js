// Simulation d'une batterie : la période refaite comme si une batterie avait stocké le surplus des panneaux pour le
// rendre à la maison plus tard (le soir, la nuit), au lieu de l'envoyer sur le réseau.
//
// Heure par heure (heures complètes seulement ; ailleurs, la batterie garde son niveau), en partant vide :
// 1. charge = le surplus injecté, dans la limite de la puissance de charge (aucune si elle n'est pas donnée) et de la
//    place libre ;
// 2. décharge = l'électricité achetée au réseau, dans la limite de la puissance de décharge et de ce qui est stocké
//    (une batterie « plug & play », branchée sur une prise, rend 800 W au plus : DECHARGE_DEFAUT).
// Les pertes (rendement aller-retour) sont comptées moitié à la charge, moitié à la décharge. La consommation de la
// maison ne change pas : la batterie remplace une partie de l'achat au réseau.
//
// Ce que la batterie rapporte = kWh rendus à la maison × prix du kWh acheté à cette heure-là (moteur/prix.js : Tempo,
// heures creuses…) − kWh pris au surplus × prix de vente (le surplus stocké n'est plus
// vendu).
//
// Limite : au sein d'une heure, charge et décharge se suivent dans le bon ordre au mieux ; la simulation est donc un
// peu optimiste, comme celle de l'agrandissement. Elle ne compte ni l'usure de la batterie, ni sa consommation propre.

import { indices } from "./bilan.js";
import { energie } from "./indicateurs.js";
import { prixAu } from "./reglages.js";
import { cleMois } from "./temps.js";

export const RENDEMENT_DEFAUT = 0.9;
export const DUREE_VIE_DEFAUT = 15;
/** Batterie proposée au départ (kWh utiles), à remplacer par un vrai devis. */
export const CAPACITE_DEFAUT = 5;
/** Prix de départ proposé (€ par kWh de capacité) : 1 000 € les 5 kWh. */
export const PRIX_KWH_DEFAUT = 200;
/** Puissance de charge proposée (kW). */
export const CHARGE_DEFAUT = 2.5;
/** Puissance de décharge proposée (kW) : le plafond des batteries « plug & play », branchées sur une prise. */
export const DECHARGE_DEFAUT = 0.8;

const EPS = 1e-9;

/** Batterie proposée au départ : 5 kWh utiles, 1 000 €, 15 ans, charge à 2 500 W,
 * décharge à 800 W (plug & play). */
export function batterieParDefaut() {
  return {
    capacite: CAPACITE_DEFAUT, puissance_charge: CHARGE_DEFAUT, puissance_decharge: DECHARGE_DEFAUT, rendement: RENDEMENT_DEFAUT,
    cout: CAPACITE_DEFAUT * PRIX_KWH_DEFAUT, duree: DUREE_VIE_DEFAUT,
  };
}

class CumulBatterie {
  constructor() {
    this.charge = 0; this.decharge = 0; this.gain = 0; this.jours = 0; this.joursPleins = 0; this.joursVides = 0;
  }
}

/** Simule la batterie {capacite (kWh utiles), puissance_charge (kW, null = sans limite), puissance_decharge (kW),
 * rendement (0–1)} sur la période. Rend {charge,
 * decharge, niveau} (kWh par heure du bilan), les cumuls `total` et `mois` (Map « 2026-06 » → cumul) : kWh chargés
 * et rendus, gain (€), jours, jours où elle s'est remplie, jours où elle n'a rien rendu ; et `avant` / `apres`, les
 * indicateurs de la période sans et avec la batterie. null sans injection ni achat au réseau. */
export function simulerBatterie(b, { capacite, puissance_charge = null, puissance_decharge, rendement }, debut, fin) {
  if (!b.avecInj || !b.avecSout || !(capacite > 0) || !(puissance_decharge > 0) || !(rendement > 0)) return null;
  const pc = puissance_charge > 0 ? puissance_charge : Infinity;
  const r = b.reglages;
  const eta = Math.sqrt(Math.min(1, rendement));
  const [i0, i1] = indices(b, debut, fin);
  const charge = new Float64Array(b.n), decharge = new Float64Array(b.n), niveau = new Float64Array(b.n).fill(NaN);
  const total = new CumulBatterie(), mois = new Map();
  let soc = 0, jourPrec = null, vente = 0, cm = null, plein = false, rendu = 0, mesure = false;
  const finirJour = () => {
    if (jourPrec === null || !mesure) return; // un jour sans aucune heure mesurée ne compte pas
    for (const c of [total, cm]) { c.jours++; if (plein) c.joursPleins++; if (rendu < EPS) c.joursVides++; }
  };
  for (let i = i0; i < i1; i++) {
    const j = b.jour[i];
    if (j !== jourPrec) {
      finirJour();
      jourPrec = j; plein = false; rendu = 0; mesure = false;
      vente = prixAu(r.prix_vente, j);
      const k = cleMois(j);
      if (!mois.has(k)) mois.set(k, new CumulBatterie());
      cm = mois.get(k);
    }
    if (b.complet[i]) {
      mesure = true;
      const c = Math.max(0, Math.min(b.inj[i], pc, (capacite - soc) / eta));
      soc = Math.min(capacite, soc + c * eta);
      const d = Math.max(0, Math.min(b.sout[i], puissance_decharge, soc * eta));
      soc = Math.max(0, soc - d / eta);
      charge[i] = c; decharge[i] = d;
      const g = d * b.achat[i] - c * vente;
      for (const x of [total, cm]) { x.charge += c; x.decharge += d; x.gain += g; }
      rendu += d;
      if (soc >= capacite - 1e-6) plein = true;
    }
    niveau[i] = soc;
  }
  finirJour();
  const avant = energie(b, debut, fin);
  const consommation = avant.consommation;
  const injection = avant.injection - total.charge, soutirage = avant.soutirage - total.decharge;
  const apres = {
    production: avant.production, consommation, injection, soutirage,
    taux_autoconsommation: avant.production ? (avant.production - injection) / avant.production : null,
    taux_autoproduction: consommation ? (consommation - soutirage) / consommation : null,
    economies: avant.economies + total.gain,
    pertes: total.charge - total.decharge - soc, // ce qui reste stocké à la fin n'est pas perdu
  };
  return { charge, decharge, niveau, total, mois, avant, apres, reste: soc };
}

/** Retour sur investissement d'une batterie de coût `cout` et de durée de vie `duree` (ans), d'après une simulation
 * sur `nbJours` jours (ramenée à un an). */
export function bilanBatterie(sim, { capacite, cout, duree }, nbJours) {
  const an = 365 / nbJours;
  const gainAn = sim.total.gain * an, renduAn = sim.total.decharge * an;
  return {
    gain_an: gainAn,
    rendu_an: renduAn,
    charge_an: sim.total.charge * an,
    remboursement: cout > 0 && gainAn > 0 ? cout / gainAn : null,
    bilan_vie: gainAn * duree - cout,
    cout_kwh_rendu: renduAn > 0 ? cout / (renduAn * duree) : null,
    cycles_an: renduAn / capacite,
  };
}

/** Le même calcul pour plusieurs capacités (même prix par kWh, mêmes puissances : celle d'une
 * batterie plug & play ne grandit pas avec sa capacité) : [{capacite,
 * gain_an, remboursement, bilan_vie}]. */
export function parCapacite(b, batterie, debut, fin, capacites) {
  const nbJours = fin - debut + 1;
  return capacites.map((capacite) => {
    const x = { ...batterie, capacite, cout: (batterie.cout / batterie.capacite) * capacite };
    const s = simulerBatterie(b, x, debut, fin);
    return { capacite, ...bilanBatterie(s, x, nbJours) };
  });
}

/** Les indicateurs de la période avec la batterie, sous la même forme que ceux sans (moteur/indicateurs.js) :
 * production, injection, soutirage, consommation, autoconsommation (ce que la maison n'a pas pris au réseau, panneaux
 * directement ou par la batterie), taux, economies ; `sim` : la simulation. null sans injection ni achat au réseau. */
export function avecBatterie(b, batterie, debut, fin) {
  const sim = simulerBatterie(b, batterie, debut, fin);
  if (!sim) return null;
  const a = sim.apres;
  return {
    sim, production: a.production, injection: a.injection, soutirage: a.soutirage, consommation: a.consommation,
    autoconsommation: a.consommation - a.soutirage, taux_autoconsommation: a.taux_autoconsommation,
    taux_autoproduction: a.taux_autoproduction, economies: a.economies,
  };
}
