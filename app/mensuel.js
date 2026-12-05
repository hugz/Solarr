// Onglet « Évolution mensuelle » : production (consommée sur place, injectée), consommation de la maison (panneaux,
// réseau), taux et rendement mois par mois, tableau détaillé.

import { parMois } from "../moteur/indicateurs.js";
import { INJECTION, RESEAU, SOLAIRE } from "./cartes.js";
import * as f from "./format.js";
import { barresEmpilees, barresGroupees, barresSimples } from "./graphiques.js";
import { moisLibelles } from "./synthese.js";

/** Libellé de mois sur plusieurs lignes : « août », « 2026 », « (partiel) ». */
const lignesMois = (libelle) => libelle.split(" ");

/** Tableau triable : colonnes [{titre, valeurs, format, cle}] ; tri = {colonne, sens}. */
export function tableau(id, colonnes, nbLignes, tri) {
  const ordre = [...Array(nbLignes).keys()];
  if (tri && tri.colonne !== undefined && colonnes[tri.colonne]) {
    const v = colonnes[tri.colonne].cle ?? colonnes[tri.colonne].valeurs;
    ordre.sort((i, j) => ((v[i] ?? -Infinity) < (v[j] ?? -Infinity) ? -1 : (v[i] ?? -Infinity) > (v[j] ?? -Infinity) ? 1 : i - j) * tri.sens);
  }
  const tetes = colonnes.map((c, k) => `<th data-action="trier" data-valeur="${id}:${k}" scope="col">${f.esc(c.titre)}`
    + `${tri?.colonne === k ? (tri.sens > 0 ? " ↑" : " ↓") : ""}</th>`).join("");
  const lignes = ordre.map((i) => `<tr>${colonnes.map((c) => `<td>${c.format ? c.format(c.valeurs[i]) : f.esc(c.valeurs[i])}</td>`).join("")}</tr>`).join("");
  return `<div class="tableau-defile"><table class="tableau"><thead><tr>${tetes}</tr></thead><tbody>${lignes}</tbody></table></div>`;
}

const legendeGraphique = (parts) => `<div class="legende-graphique">${parts.map(([c, t]) => `<span><i style="background:${c}"></i>${f.esc(t)}</span>`).join("")}</div>`;

export function ongletMensuel(etat, b, debut, fin, graphique) {
  const groupes = parMois(b, debut, fin);
  const mois = moisLibelles(debut, fin, [...groupes.keys()]);
  const c = mois.map(([cle]) => groupes.get(cle));
  const categories = mois.map(([cle, l]) => ({ lignes: lignesMois(l), cle }));
  const infos = (fn) => mois.map(([, l], i) => `${l}\n${fn(c[i])}`);
  const morceaux = [];

  if (b.avecInj) {
    graphique("m-production", (largeur) => barresEmpilees(largeur, { categories, titreY: "kWh", textes: c.map((x) => f.nombre(x.production)),
      series: [{ couleur: SOLAIRE, valeurs: c.map((x) => x.autoconsommation), infos: infos((x) => `Consommée sur place : ${f.kwh(x.autoconsommation, 1)}`) },
        { couleur: INJECTION, valeurs: c.map((x) => x.injection), infos: infos((x) => `Injectée : ${f.kwh(x.injection, 1)}`) }] }));
    morceaux.push(`<h4>Production : ${f.kwh(c.reduce((s, x) => s + x.production, 0))}</h4>`,
      legendeGraphique([[SOLAIRE, "consommée sur place"], [INJECTION, "injectée (surplus)"]]), '<div data-graphique="m-production"></div>');
  } else {
    graphique("m-production", (largeur) => barresSimples(largeur, { categories, titreY: "kWh", valeurs: c.map((x) => x.production),
      couleurs: c.map(() => SOLAIRE), infos: infos((x) => `Production : ${f.kwh(x.production, 1)}`) }));
    morceaux.push(`<h4>Production : ${f.kwh(c.reduce((s, x) => s + x.production, 0))}</h4>`, '<div data-graphique="m-production"></div>');
  }
  if (b.avecInj && b.avecSout) {
    graphique("m-conso", (largeur) => barresEmpilees(largeur, { categories, titreY: "kWh", textes: c.map((x) => f.nombre(x.consommation)),
      series: [{ couleur: SOLAIRE, valeurs: c.map((x) => x.autoconsommation), infos: infos((x) => `Venue des panneaux : ${f.kwh(x.autoconsommation, 1)}`) },
        { couleur: RESEAU, valeurs: c.map((x) => x.soutirage), infos: infos((x) => `Achetée au réseau : ${f.kwh(x.soutirage, 1)}`) }] }));
    morceaux.push(`<h4>Consommation de la maison : ${f.kwh(c.reduce((s, x) => s + x.consommation, 0))}</h4>`,
      legendeGraphique([[SOLAIRE, "venue des panneaux"], [RESEAU, "achetée au réseau"]]), '<div data-graphique="m-conso"></div>');
  }
  if (b.avecInj) {
    const series = [{ nom: "Autoconsommation", couleur: SOLAIRE, valeurs: c.map((x) => (x.taux_autoconsommation ?? 0) * 100),
      infos: infos((x) => `Autoconsommation : ${f.pct(x.taux_autoconsommation)} de la production consommée sur place`) }];
    if (b.avecSout) series.push({ nom: "Autosuffisance", couleur: RESEAU, valeurs: c.map((x) => (x.taux_autoproduction ?? 0) * 100),
      infos: infos((x) => `Autosuffisance : ${f.pct(x.taux_autoproduction)} de la consommation venue des panneaux`) });
    graphique("m-taux", (largeur) => barresGroupees(largeur, { categories, series, titreY: "%", hauteur: 280 }));
    morceaux.push("<h4>Taux mois par mois</h4>",
      legendeGraphique(series.map((s) => [s.couleur, s.nom === "Autoconsommation" ? "autoconsommation (part de la production consommée sur place)" : "autosuffisance (part de la consommation venue des panneaux)"])),
      '<div data-graphique="m-taux"></div>');
  }
  graphique("m-rendement", (largeur) => barresSimples(largeur, { categories, titreY: "kWh/kWc", hauteur: 260, valeurs: c.map((x) => x.production_specifique),
    couleurs: c.map(() => SOLAIRE), infos: infos((x) => `Rendement : ${f.nombre(x.production_specifique, 1)} kWh/kWc`) }));
  morceaux.push("<h4>Rendement : production par kWc installé</h4>", '<div data-graphique="m-rendement"></div>');

  const colonnes = [
    { titre: "Mois", valeurs: mois.map(([, l]) => l), cle: mois.map(([k]) => k) },
    { titre: "Production", valeurs: c.map((x) => x.production), format: (x) => f.kwh(x, 1) },
    { titre: "kWh/kWc", valeurs: c.map((x) => x.production_specifique), format: (x) => f.nombre(x, 1) },
  ];
  if (b.avecInj) {
    colonnes.push({ titre: "Consommée sur place", valeurs: c.map((x) => x.autoconsommation), format: (x) => f.kwh(x, 1) },
      { titre: "Injectée", valeurs: c.map((x) => x.injection), format: (x) => f.kwh(x, 1) });
  }
  if (b.avecInj && b.avecSout) {
    colonnes.push({ titre: "Achetée", valeurs: c.map((x) => x.soutirage), format: (x) => f.kwh(x, 1) },
      { titre: "Consommation", valeurs: c.map((x) => x.consommation), format: (x) => f.kwh(x, 1) });
  }
  if (b.avecInj) colonnes.push({ titre: "Autoconsommation", valeurs: c.map((x) => x.taux_autoconsommation), format: (x) => f.pct(x) });
  if (b.avecInj && b.avecSout) colonnes.push({ titre: "Autosuffisance", valeurs: c.map((x) => x.taux_autoproduction), format: (x) => f.pct(x) });
  if (b.avecInj) colonnes.push({ titre: "Rapporté", valeurs: c.map((x) => x.economies), format: (x) => f.euros(x) });
  colonnes.push({ titre: "Heures mesurées", valeurs: c.map((x) => x.couverture), format: (x) => f.pct(x) });
  return `${morceaux.join("")}<h4>Détail mensuel</h4>${tableau("mensuel", colonnes, mois.length, etat.tri.mensuel)}
    <p class="legende">Seules les heures mesurées par tous les compteurs comptent (dernière colonne). Clic sur un titre de colonne : tri.</p>`;
}
