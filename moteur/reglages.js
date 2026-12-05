// Réglages d'une installation : les étapes des panneaux, les contrats d'électricité, le prix du kWh vendu, le rôle de
// chaque compteur. Rien de propre à un foyer dans le code : tout est ici, saisi dans l'assistant.
//
//   panneaux   : [{depuis (jour), kwc (puissance TOTALE après cette étape), cout (€ de cette étape)}], triés
//   contrats   : [{depuis (jour ou null = depuis toujours), offre (code de offres/, ou « autre »), puissance_kva,
//                  heures_creuses ({plages, plages_ete} en minutes ; null = 22h-6h supposé), jour_choisi (lun, mer
//                  ou ven : Zen Week-End Plus), prix (€/kWh TTC, contrat « autre » seulement)}], triés ; en JSON, les
//                  plages en texte (« 22:00-06:00 »)
//   prix_vente : [{depuis (jour ou null = depuis toujours), prix (€/kWh TTC)}], triés (0 : surplus injecté non payé)
//   roles      : {id du compteur : "production" | "injection" | "reseau" | "ignore"}
//   bornes     : {id du compteur : {du, au}} (jours, inclus ; null = sans limite) : un capteur remplacé par un autre,
//                une prise qui a continué de compter zéro après avoir été débranchée…

import { CATALOGUE } from "./catalogue.js";
import { lirePlage, plageEnTexte } from "./offres.js";
import { AUTRE, JOURS_CHOISIS, PUISSANCES } from "./prix.js";
import { deIso, iso } from "./temps.js";

export const ROLES = {
  production: "Production solaire",
  injection: "Injection dans le réseau (surplus)",
  reseau: "Consommation depuis le réseau (soutirage)",
  ignore: "Ignoré",
};

const nombre = (x, nom, min = 0) => {
  const v = Number(x);
  if (!Number.isFinite(v) || v < min) throw new Error(`réglage invalide : ${nom}`);
  return v;
};

const jourOuNull = (x) => (x === null || x === undefined ? null : deIso(x));

function lirePrix(liste, nom) {
  const r = (liste ?? []).map((p) => ({ depuis: jourOuNull(p.depuis), prix: nombre(p.prix, nom) }));
  if (r.some((p, i) => p.depuis === null && i > 0)) throw new Error(`réglage invalide : ${nom}`);
  return r.sort((a, b) => (a.depuis ?? -Infinity) - (b.depuis ?? -Infinity));
}

export const contratAutre = (depuis, prix) => ({ depuis, offre: AUTRE, puissance_kva: null, heures_creuses: null, jour_choisi: "mer", prix });

function lireContrat(c) {
  const depuis = jourOuNull(c.depuis);
  if (c.offre === AUTRE) return contratAutre(depuis, nombre(c.prix, "prix d'achat"));
  if (!CATALOGUE.has(c.offre)) throw new Error(`réglage invalide : offre inconnue (${c.offre})`);
  const kva = Number(c.puissance_kva);
  if (!PUISSANCES.includes(kva)) throw new Error(`réglage invalide : puissance (${c.puissance_kva})`);
  const jour = c.jour_choisi || "mer";
  if (!(jour in JOURS_CHOISIS)) throw new Error("réglage invalide : jour choisi");
  const hc = c.heures_creuses;
  return { depuis, offre: c.offre, puissance_kva: kva, jour_choisi: jour, prix: null,
    heures_creuses: hc ? { plages: hc.plages.map(lirePlage), plages_ete: hc.plages_ete ? hc.plages_ete.map(lirePlage) : null } : null };
}

/** Contrats lus ; d'anciens réglages (un prix moyen par période) deviennent des contrats « autre fournisseur ». */
function lireContrats(d) {
  const liste = d.contrats ? d.contrats.map(lireContrat)
    : lirePrix(d.prix_achat, "prix d'achat").map((p) => contratAutre(p.depuis, p.prix));
  if (!liste.length || liste.some((c, i) => c.depuis === null && i > 0)) throw new Error("réglage invalide : contrats");
  return liste.sort((a, b) => (a.depuis ?? -Infinity) - (b.depuis ?? -Infinity));
}

function contratEnJson(c) {
  const depuis = c.depuis === null ? null : iso(c.depuis);
  if (c.offre === AUTRE) return { depuis, offre: AUTRE, prix: c.prix };
  const hc = c.heures_creuses;
  return { depuis, offre: c.offre, puissance_kva: c.puissance_kva, jour_choisi: c.jour_choisi,
    heures_creuses: hc ? { plages: hc.plages.map(plageEnTexte), ...(hc.plages_ete ? { plages_ete: hc.plages_ete.map(plageEnTexte) } : {}) } : null };
}

/** Réglages lus du stockage (JSON) ; une erreur s'ils sont abîmés. */
export function lire(texte) {
  const d = typeof texte === "string" ? JSON.parse(texte) : texte;
  const panneaux = (d.panneaux ?? []).map((e) => {
    const depuis = deIso(e.depuis);
    if (depuis === null) throw new Error("réglage invalide : date des panneaux");
    return { depuis, kwc: nombre(e.kwc, "puissance des panneaux", 0.01), cout: nombre(e.cout ?? 0, "coût des panneaux") };
  }).sort((a, b) => a.depuis - b.depuis);
  if (!panneaux.length) throw new Error("réglage invalide : aucun panneau");
  const contrats = lireContrats(d);
  const roles = {};
  for (const [id, role] of Object.entries(d.roles ?? {})) if (role in ROLES) roles[id] = role;
  const bornes = {};
  for (const [id, x] of Object.entries(d.bornes ?? {})) {
    const du = x.du ? deIso(x.du) : null, au = x.au ? deIso(x.au) : null;
    if (du !== null || au !== null) bornes[id] = { du, au };
  }
  return { panneaux, contrats, prix_vente: lirePrix(d.prix_vente, "prix de vente"), roles, bornes };
}

export function ecrire(r) {
  const prix = (liste) => liste.map((p) => ({ depuis: p.depuis === null ? null : iso(p.depuis), prix: p.prix }));
  return JSON.stringify({
    panneaux: r.panneaux.map((e) => ({ depuis: iso(e.depuis), kwc: e.kwc, cout: e.cout })),
    contrats: r.contrats.map(contratEnJson), prix_vente: prix(r.prix_vente), roles: r.roles,
    bornes: Object.fromEntries(Object.entries(r.bornes ?? {}).map(([id, x]) => [id, { du: x.du === null ? null : iso(x.du), au: x.au === null ? null : iso(x.au) }])),
  });
}

/** Puissance installée un jour donné (0 avant la mise en service). */
export function kwcAu(panneaux, n) {
  let k = 0;
  for (const e of panneaux) if (e.depuis <= n) k = e.kwc;
  return k;
}

/** Ce qui a été investi jusqu'à ce jour (inclus). */
export function investiAu(panneaux, n) {
  return panneaux.filter((e) => e.depuis <= n).reduce((s, e) => s + e.cout, 0);
}

export const miseEnService = (panneaux) => panneaux[0].depuis;

/** Prix d'une liste de prix un jour donné (0 avant le premier). */
export function prixAu(liste, n) {
  let p = 0;
  for (const x of liste) if (x.depuis === null || x.depuis <= n) p = x.prix;
  return p;
}
