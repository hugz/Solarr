// Onglet « Batterie » : et avec une batterie ? Les 365 derniers jours refaits avec une batterie qui garde le surplus
// pour le soir et la nuit (moteur/batterie.js), avec les panneaux d'aujourd'hui ou ceux de l'onglet Agrandissement :
// ce qu'elle rapporterait, en combien de temps elle serait remboursée, combien elle servirait mois par mois, et quelle
// capacité serait la plus rentable.

import { batterieParDefaut, bilanBatterie, CAPACITE_DEFAUT, CHARGE_DEFAUT, DECHARGE_DEFAUT, DUREE_VIE_DEFAUT, parCapacite, PRIX_KWH_DEFAUT, RENDEMENT_DEFAUT, simulerBatterie } from "../moteur/batterie.js";
import { parMois } from "../moteur/indicateurs.js";
import { kwcActuel, simuler } from "../moteur/simulation.js";
import { carte, eclaircir, secondaires } from "./cartes.js";
import { alerte, depliant, legende, segments } from "./composants.js";
import * as f from "./format.js";
import { barresSimples } from "./graphiques.js";
import { simulationParDefaut } from "./simulation.js";
import { moisLibelles } from "./synthese.js";

export const BATTERIE = "#3d7fd9";

const kwcTexte = (x) => f.wc(x);
const kwhTexte = (x) => `${f.nombre(x, 1).replace(/,0$/, "")} kWh`;
const ans = (x) => `${f.nombre(x, 1)} ${x < 2 ? "an" : "ans"}`;

function ecart(x, y, format) {
  const d = y - x;
  if (Math.abs(d) < 1e-9) return "=";
  return (d > 0 ? "+" : "−") + format(Math.abs(d));
}

function champ(id, libelle, valeur, unite, { pas = "0.1", min = "0", aide, vide = null } = {}) {
  return `<label class="champ"><span class="libelle"><span>${libelle}</span></span><span class="nombre"><input type="number" inputmode="decimal" step="${pas}" min="${min}" value="${valeur ?? ""}"${vide ? ` placeholder="${vide}"` : ""} data-champ="${id}" aria-label="${f.esc(aide ?? libelle)}"><span>${unite}</span></span></label>`;
}

/** Capacités essayées pour le graphique « quelle capacité ? » : de 1 kWh à au moins 10 kWh (et au-delà du choix). */
function capacites(choisie) {
  const max = Math.min(30, Math.max(10, Math.ceil(choisie * 1.5)));
  const pas = max > 15 ? 2 : 1;
  const r = [];
  for (let c = pas === 1 ? 1 : 2; c <= max; c += pas) r.push(c);
  if (!r.includes(choisie)) r.push(choisie);
  return r.sort((a, c) => a - c);
}

export function ongletBatterie(etat, b, graphique) {
  if (!b.avecInj || !b.avecSout) {
    return alerte("info", "La simulation a besoin de la production, de l'injection et de l'achat au réseau : il manque l'un des trois (onglet <i>Réglages</i>).");
  }
  const unAn = b.dernier_jour - b.premier_jour + 1 >= 365;
  const debut = unAn ? b.dernier_jour - 364 : b.premier_jour, fin = b.dernier_jour;
  const nbJours = fin - debut + 1;
  const actuel = kwcActuel(b);
  const sim = etat.sim ?? simulationParDefaut(b);
  const agrandi = etat.battPanneaux === "agrandis" && sim.kwc > actuel;
  const base = agrandi ? simuler(b, sim.kwc, sim.cout) : b;
  const batt = etat.batt ?? (etat.batt = batterieParDefaut());
  const s = simulerBatterie(base, batt, debut, fin);
  const x = bilanBatterie(s, batt, nbJours);
  const { avant, apres } = s;
  const vend = b.reglages.prix_vente.some((p) => p.prix > 0);

  const choixPanneaux = sim.kwc > actuel ? `<div class="choix-panneaux"><span class="libelle">Panneaux</span>${segments("b-panneaux",
    [["actuels", `aujourd'hui (${kwcTexte(actuel)})`], ["agrandis", `agrandis (${kwcTexte(sim.kwc)}, onglet Agrandissement)`]],
    agrandi ? "agrandis" : "actuels", "Panneaux de la simulation")}</div>` : "";
  const champs = `<div class="champs-simulation champs-batterie">
    ${champ("b-capacite", "Capacité utile", batt.capacite, "kWh", { pas: "0.5", min: "0.5", aide: "Capacité utile de la batterie en kWh" })}
    ${champ("b-cout", "Coût, pose comprise", batt.cout, "€", { pas: "10", aide: "Coût de la batterie en euros" })}
    ${champ("b-charge", "Charge max", f.enW(batt.puissance_charge), "W", { pas: "50", min: "50", vide: "sans limite", aide: "Puissance de charge maximale en watts, vide pour sans limite" })}
    ${champ("b-decharge", "Décharge max", f.enW(batt.puissance_decharge), "W", { pas: "50", min: "50", aide: "Puissance de décharge maximale en watts" })}
    ${champ("b-rendement", "Rendement", Math.round(batt.rendement * 100), "%", { pas: "1", min: "50", aide: "Rendement aller-retour en pourcentage" })}
    ${champ("b-duree", "Durée de vie", batt.duree, "ans", { pas: "1", min: "1", aide: "Durée de vie en années" })}
  </div>
  ${choixPanneaux}
  ${legende(`Proposé au départ : ${kwhTexte(CAPACITE_DEFAUT)} utiles pour ${f.euros(CAPACITE_DEFAUT * PRIX_KWH_DEFAUT, 0)}, une charge de ${f.nombre(CHARGE_DEFAUT * 1000, 0)} W et une décharge de ${f.nombre(DECHARGE_DEFAUT * 1000, 0)} W au plus (le plafond des batteries « plug &amp; play », branchées sur une prise), ${f.pct(RENDEMENT_DEFAUT, 0)} de rendement et ${DUREE_VIE_DEFAUT} ans de durée de vie : des valeurs de départ, à remplacer par celles d'un vrai devis. Le coût suit la capacité (${f.euros(PRIX_KWH_DEFAUT, 0)} par kWh) tant qu'il n'est pas saisi. La capacité <b>utile</b> est celle qu'on peut vraiment utiliser (souvent un peu moins que la capacité affichée).`)}`;

  // --- Les deux cartes ---
  const rembourse = x.remboursement !== null && x.remboursement <= batt.duree;
  const phraseVie = x.bilan_vie >= 0
    ? `Sur ses ${batt.duree} ans de vie, elle rapporterait <b>${f.euros(x.bilan_vie, 0)}</b> de plus qu'elle n'a coûté.`
    : `Sur ses ${batt.duree} ans de vie, elle coûterait <b>${f.euros(-x.bilan_vie, 0)}</b> de plus qu'elle ne rapporte.`;
  const cartes = `<div class="en"><div class="en-cartes">
    ${carte(`<div class="en-question">La batterie rapporterait</div>
      <div class="en-montant en-gain">+${f.euros(x.gain_an, 0)}<small>par an</small></div>
      <p class="en-phrase"><b>${f.kwh(x.rendu_an)}</b> par an rendus à la maison le soir et la nuit, autant de moins à acheter${vend ? ` ; <b>${f.kwh(x.charge_an)}</b> de surplus en moins à vendre` : " ; le surplus stocké n'était pas payé"}.</p>`, { classe: "baisse" })}
    ${carte(`<div class="en-question">Elle (${f.euros(batt.cout, 0)}) serait remboursée en</div>
      <div class="en-montant ${rembourse ? "en-gain" : "en-hausse"}">${x.remboursement === null ? "—" : `${f.nombre(x.remboursement, 1)}<small>${x.remboursement < 2 ? "an" : "ans"}</small>`}</div>
      <p class="en-phrase">${x.remboursement === null ? "Rien à rembourser, ou rien de gagné." : `${rembourse ? "avant" : "<b>après</b>"} la fin de sa durée de vie (${batt.duree} ans). ${phraseVie}`}</p>`, { classe: rembourse ? "baisse" : "hausse" })}
    </div>
    ${secondaires([
      ["Cycles par an", f.nombre(x.cycles_an, 0), "Nombre de fois où la batterie aurait été entièrement vidée, en équivalent : kWh rendus ÷ capacité."],
      ["Coût du kWh rendu", x.cout_kwh_rendu === null ? "—" : f.euros(x.cout_kwh_rendu, 3), `Coût de la batterie ÷ kWh qu'elle rendrait sur sa durée de vie. À comparer au prix moyen du kWh acheté (${s.avant.prix_moyen_achat === null ? "—" : f.euros(s.avant.prix_moyen_achat, 4)}) : plus haut, elle ne vaut pas le coup.`],
      ["Jours où elle se remplit", s.total.jours ? f.pct(s.total.joursPleins / s.total.jours, 0) : "—", "Part des jours où la batterie a été pleine à un moment : le surplus de ces jours-là ne tient pas dedans (plus grande, elle en garderait davantage)."],
      ["Jours où elle ne sert pas", s.total.jours ? f.pct(s.total.joursVides / s.total.jours, 0) : "—", "Part des jours où elle n'a rien rendu à la maison : pas de surplus la veille ou le jour même (l'hiver, surtout)."],
      ["Surplus encore injecté", f.kwh(apres.injection), "Ce qui partirait encore sur le réseau, la batterie pleine ou trop lente."],
      ["Pertes", f.kwh(apres.pertes), "Énergie perdue en chargeant et en déchargeant la batterie (rendement)."],
    ])}</div>`;

  // --- Tableau sans / avec ---
  const pts = (v) => `${f.nombre(v * 100, 1)} pts`;
  const lignes = [
    ["Consommée sur place", avant.autoconsommation, avant.consommation - apres.soutirage, (v) => f.kwh(v)],
    ["Injectée (surplus)", avant.injection, apres.injection, (v) => f.kwh(v)],
    ["Achetée au réseau", avant.soutirage, apres.soutirage, (v) => f.kwh(v)],
    ["Autoconsommation", avant.taux_autoconsommation, apres.taux_autoconsommation, (v) => f.pct(v), pts],
    ["Autosuffisance", avant.taux_autoproduction, apres.taux_autoproduction, (v) => f.pct(v), pts],
    ["Rapporté par les panneaux", avant.economies, apres.economies, (v) => f.euros(v, 0)],
  ];
  const tableauHtml = `<div class="tableau-defile"><table class="tableau comparaison"><thead><tr><th>${unAn ? "Sur les 365 derniers jours" : `Sur ${nbJours} jours`}</th><th>Sans batterie</th><th>Avec ${kwhTexte(batt.capacite)}</th><th>Écart</th></tr></thead><tbody>`
    + lignes.map(([t, v1, v2, fmt, fmtEcart]) => `<tr><td>${t}</td><td>${fmt(v1)}</td><td><b>${fmt(v2)}</b></td><td>${ecart(v1, v2, fmtEcart ?? fmt)}</td></tr>`).join("")
    + "</tbody></table></div>";

  // --- Utilisation mois par mois ---
  const groupes = parMois(base, debut, fin);
  const mois = moisLibelles(debut, fin, [...groupes.keys()]);
  const utilisation = mois.map(([k]) => { const m = s.mois.get(k); return m && m.jours ? m.decharge / (batt.capacite * m.jours) : 0; });
  graphique("b-mois", (largeur) => barresSimples(largeur, {
    categories: mois.map(([, l]) => ({ lignes: l.split(" ") })), titreY: "%", hauteur: 280,
    valeurs: utilisation.map((u) => u * 100), couleurs: mois.map(() => BATTERIE),
    infos: mois.map(([k, l], i) => {
      const m = s.mois.get(k);
      return m ? `${l}\nUtilisation : ${f.pct(utilisation[i], 0)}\n${f.kwh(m.decharge, 1)} rendus à la maison (${f.euros(m.gain, 2)})\nPleine ${m.joursPleins} jour(s) sur ${m.jours}, inutile ${m.joursVides} jour(s)` : l;
    }),
  }));

  // --- Quelle capacité ? ---
  const essais = parCapacite(base, batt, debut, fin, capacites(batt.capacite));
  const meilleure = essais.reduce((m, e) => (e.bilan_vie > m.bilan_vie ? e : m), essais[0]);
  graphique("b-capacites", (largeur) => barresSimples(largeur, {
    categories: essais.map((e) => ({ lignes: [kwhTexte(e.capacite)] })), titreY: "€ par an", hauteur: 280,
    valeurs: essais.map((e) => Math.max(0, e.gain_an)),
    couleurs: essais.map((e) => (e.capacite === batt.capacite ? BATTERIE : eclaircir(BATTERIE, 0.45))),
    infos: essais.map((e) => `${kwhTexte(e.capacite)} (${f.euros(e.cout ?? (batt.cout / batt.capacite) * e.capacite, 0)})\nRapporterait ${f.euros(e.gain_an, 0)} par an\n`
      + `${e.remboursement === null ? "Jamais remboursée" : `Remboursée en ${ans(e.remboursement)}`}\nSur ${batt.duree} ans : ${f.signe(e.bilan_vie, f.euros(Math.abs(e.bilan_vie), 0))}`),
  }));
  const phraseMeilleure = meilleure.bilan_vie > 0
    ? `Au prix choisi (${f.euros(batt.cout / batt.capacite, 0)} le kWh), la capacité la plus rentable sur ${batt.duree} ans serait <b>${kwhTexte(meilleure.capacite)}</b> : ${f.euros(meilleure.bilan_vie, 0)} de plus que son coût.`
    : `Au prix choisi (${f.euros(batt.cout / batt.capacite, 0)} le kWh), <b>aucune capacité ne serait remboursée</b> en ${batt.duree} ans avec ces panneaux et cette consommation.`;

  return `<h2>Et avec une batterie ?</h2>
    ${legende(`Les ${unAn ? "365 derniers jours" : `${nbJours} jours mesurés`} (du ${f.date(debut)} au ${f.date(fin)}, quelle que soit la période de l'en-tête), refaits comme si une batterie avait gardé le surplus des panneaux${agrandi ? ` (agrandis à ${kwcTexte(sim.kwc)})` : ""} pour le rendre à la maison plus tard.`)}
    ${unAn ? "" : alerte("attention", "Moins d'un an de mesures : les saisons manquantes ne comptent pas, le résultat par an est une extrapolation.")}
    ${champs}${cartes}${tableauHtml}
    <h4>Utilisation de la batterie, mois par mois</h4>
    <div data-graphique="b-mois"></div>
    ${legende("Utilisation = kWh rendus à la maison ÷ (capacité × jours du mois) : 100 %, c'est une batterie remplie puis vidée chaque jour (au-delà, plus d'une fois par jour). Passer la souris sur un mois pour le détail.")}
    <h4>Quelle capacité ?</h4>
    <div data-graphique="b-capacites"></div>
    ${legende(`Ce que rapporterait chaque capacité par an (la vôtre en foncé), au même prix par kWh et avec les mêmes puissances de charge et de décharge. ${phraseMeilleure}`)}
    ${depliant("Comment la simulation est faite", `<ul>
      <li>Heure par heure, en partant d'une batterie vide : le surplus qui partait sur le réseau la charge (dans la limite de sa puissance de charge, s'il y en a une, et de la place libre), puis elle rend à la maison ce qui était acheté au réseau (dans la limite de sa puissance de décharge et de ce qu'elle contient). Les puissances sont comptées heure par heure : 0,8 kW, c'est 0,8 kWh rendus par heure au plus. Un appel de plus de 800 W pendant moins d'une heure (four, bouilloire) n'est pas vu : l'effet de ce plafond est un peu sous-estimé.</li>
      <li>Les pertes (rendement aller-retour) sont comptées moitié à la charge, moitié à la décharge. La consommation de la maison ne change pas.</li>
      <li>Ce qu'elle rapporte = kWh rendus × prix du kWh acheté − kWh stockés × prix de vente du surplus (le surplus stocké n'est plus vendu), au prix de votre contrat à chaque heure (heures pleines ou creuses, jour Tempo…) et à ses dates.</li>
      <li>Limites : au sein d'une heure, la simulation suppose que charge et décharge se suivent au mieux (un peu optimiste). Ni l'usure de la batterie (elle perd un peu de capacité chaque année), ni sa consommation propre, ni l'entretien ne sont comptés.</li></ul>`, { id: "calcul-batterie" })}`;
}
