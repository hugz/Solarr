// Le tableau de bord : en-tête (titre, période), avertissements, onglets.

import { KWC_PLAUSIBLE, phraseWc } from "./assistant.js";
import { kwcAu } from "../moteur/reglages.js";
import { anneeCivile, anneeEnCours, derniersMois, glissant365 } from "../moteur/periodes.js";
import { amj } from "../moteur/temps.js";
import { alerte, bouton, champDate, liste, radios } from "./composants.js";
import * as f from "./format.js";
import { icone } from "./icones.js";

export const SEUIL_COUVERTURE = 0.95;
export const ONGLETS = [
  ["synthese", "Synthèse", "soleil"], ["mensuel", "Évolution mensuelle", "mensuel"], ["jour", "Jour par jour", "jour"],
  ["simulation", "Agrandissement", "science", "Agrandir"], ["batterie", "Batterie", "batterie"], ["reglages", "Réglages", "reglages"],
];
export const PERIODES = [["365", "365 derniers jours"], ["service", "Depuis la mise en service"], ["mois", "Derniers mois"],
  ["annee-en-cours", "Année en cours"], ["annee", "Année civile"], ["libre", "Dates libres"]];

// --- Période ------------------------------------------------------------------------------------------------

export function annees(b) {
  const r = [];
  for (let a = amj(b.dernier_jour).a; a >= amj(b.premier_jour).a; a--) r.push(a);
  return r;
}

/** [début, fin] choisis, bornés aux données. */
export function bornes(p, b) {
  const dernier = b.dernier_jour, premier = b.premier_jour;
  let x;
  if (p.choix === "mois") x = derniersMois(p.nbMois, dernier);
  else if (p.choix === "service") x = [premier, dernier];
  else if (p.choix === "annee-en-cours") x = anneeEnCours(dernier);
  else if (p.choix === "annee") x = anneeCivile(p.annee ?? annees(b)[Math.min(1, annees(b).length - 1)]);
  else if (p.choix === "libre") x = [p.du ?? Math.max(glissant365(dernier)[0], premier), p.au ?? dernier];
  else x = glissant365(dernier);
  return [Math.max(x[0], premier), Math.min(x[1], dernier)];
}

function libellePeriode(p, b) {
  if (p.choix === "mois") return p.nbMois === 1 ? "Dernier mois" : `${p.nbMois} derniers mois`;
  if (p.choix === "annee") return `Année ${p.annee ?? annees(b)[Math.min(1, annees(b).length - 1)]}`;
  return PERIODES.find(([k]) => k === p.choix)[1];
}

function fenetrePeriode(p, b) {
  let detail = "";
  if (p.choix === "mois") {
    detail = `<label class="champ"><span class="libelle">Nombre de mois</span><input type="number" min="1" max="60" value="${p.nbMois}" data-champ="p-mois"></label>`;
  } else if (p.choix === "annee") {
    const a = annees(b);
    detail = liste("p-annee", "Année", a.map((x) => [x, x]), p.annee ?? a[Math.min(1, a.length - 1)]);
  } else if (p.choix === "libre") {
    const [du, au] = bornes(p, b);
    detail = champDate("p-du", "Du", du, b.premier_jour, b.dernier_jour, { ouvert: p.calendrier })
      + champDate("p-au", "Au", au, b.premier_jour, b.dernier_jour, { ouvert: p.calendrier });
  }
  return `<div class="fenetre" data-fenetre="periode">${radios("p-choix", "Période", PERIODES, p.choix)}${detail}</div>`;
}

// --- En-tête ------------------------------------------------------------------------------------------------

/** Logo, titre et sous-titre. Le sous-titre est fait de `parties` (« **gras** » accepté) séparées par « · » ; sur
 * téléphone, seules les `essentielles` premières sont affichées. */
export function marque(parties, essentielles = 2) {
  const morceaux = parties.map((p, i) => {
    const t = (i ? " · " : "") + f.gras(p);
    return i >= essentielles ? `<span class="en-plus">${t}</span>` : t;
  }).join("");
  return `<div class="marque"><img class="logo" src="assets/solarr.svg" alt=""><div><h1>Solarr</h1><p>${morceaux}</p></div></div>`;
}

export function entete(etat, b, e, debut, fin) {
  const p = etat.periode;
  const sousTitre = [`du **${f.date(debut)}** au **${f.date(fin)}**`, f.wc(kwcAu(b.reglages.panneaux, fin)),
    e.couverture !== null ? `${f.pct(e.couverture)} des heures mesurées` : "", `données jusqu'au ${f.date(b.dernier_jour)}`];
  return `<header class="entete">${marque(sousTitre.filter(Boolean))}
    <div class="reglages-entete">
      <div class="periode">${bouton(`${f.esc(libellePeriode(p, b))} ${icone(p.ouverte ? "haut" : "bas")}`, "periode", { ico: "calendrier" })}
        ${p.ouverte ? fenetrePeriode({ ...p, calendrier: etat.calendrier }, b) : ""}</div>
    </div></header>`;
}

/** Avertissements sous l'en-tête. */
export function avertissements(b, e) {
  const r = [];
  const c = e.couverture;
  if (c !== null && c < SEUIL_COUVERTURE) {
    r.push(alerte("attention", `Seulement ${f.pct(c)} des heures de la période sont mesurées par tous les compteurs : les totaux sont sous-estimés (les taux restent justes sur les heures mesurées).`));
  }
  if (!b.avecInj) r.push(alerte("info", "Pas de compteur d'<b>injection</b> : production et rendement seulement (ni autoconsommation, ni économies). Onglet <i>Réglages</i> pour en ajouter un."));
  else if (!b.avecSout) r.push(alerte("info", "Pas de mesure de l'<b>achat au réseau</b> : consommation de la maison et autosuffisance inconnues. Onglet <i>Réglages</i> pour ajouter la courbe du Linky ou le compteur général."));
  const grand = b.reglages.panneaux.find((x) => x.kwc > KWC_PLAUSIBLE);
  if (grand) {
    r.push(alerte("attention", `${phraseWc(grand.kwc)} Avant, ce champ était en kWc : une puissance saisie en Wc y a été multipliée par 1 000. Le rendement, le coût du Wc et les simulations en dépendent.`
      + `<div style="margin-top:.6rem">${bouton(`Corriger : ${f.wc(grand.kwc / 1000)}`, "corriger-wc", { type: "primaire", ico: "valider" })}</div>`));
  }
  for (const m of b.avertissements) r.push(alerte("attention", f.esc(m)));
  return r.join("");
}

export function barreOnglets(choisi, avecSimulation) {
  return `<nav class="onglets" role="tablist">${ONGLETS.filter(([k]) => avecSimulation || (k !== "simulation" && k !== "batterie")).map(([k, titre, ico, court]) =>
    `<button type="button" role="tab" aria-selected="${k === choisi}" class="${k === choisi ? "choisi" : ""}" data-action="onglet" data-valeur="${k}">`
    + `${icone(ico)}${court ? `<span class="titre-long">${titre}</span><span class="titre-court">${court}</span>` : `<span>${titre}</span>`}</button>`).join("")}</nav>`;
}
