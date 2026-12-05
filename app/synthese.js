// Onglet « Synthèse » : production et rendement, schéma animé des flux et jauges, économies, remboursement des
// panneaux, puis les chiffres secondaires.

import { energie, investissement, meilleurJour, parMois, DUREE_VIE_ANS } from "../moteur/indicateurs.js";
import { jour, joursDuMois, local } from "../moteur/temps.js";
import { barresMois, camembert, carte, GAIN, jauge, schemaFlux, secondaires, SOLAIRE } from "./cartes.js";
import { depliant } from "./composants.js";
import * as f from "./format.js";

/** [[clé, libellé], …] des mois de la période, « (partiel) » si le mois n'est pas entier. */
export function moisLibelles(debut, fin, cles) {
  return cles.map((cle) => {
    const [an, m] = cle.split("-").map(Number);
    const partiel = jour(an, m, 1) < debut || jour(an, m, joursDuMois(an, m)) > fin;
    return [cle, f.mois(cle) + (partiel ? " (partiel)" : "")];
  });
}

const kwhCourt = (x) => f.nombre(x, x < 10 ? 1 : 0);
const eurosCourt = (x) => f.nombre(x, x < 10 ? 1 : 0);

function carteProduction(e, mois, b, debut, fin) {
  const unAn = fin - debut + 1 >= 365;
  return carte(`<div class="en-question">Production solaire</div>
    <div class="en-montant" style="color:${SOLAIRE}">${f.kwh(e.production)}${b.avecInj ? `<small>dont ${f.kwh(e.injection)} injectés</small>` : ""}</div>
    <p class="en-phrase">${b.avecInj ? `<b>${f.kwh(e.autoconsommation)}</b> consommés sur place, <b>${f.kwh(e.injection)}</b> injectés dans le réseau` : "Produits"}${unAn ? "" : " sur la période"}${e.couverture < 1 ? ", sur les heures mesurées" : ""}.</p>
    <div class="en-etiquette">Production mois par mois (kWh)</div>
    ${barresMois(mois.map(([cle, libelle, c]) => ({ cle, valeur: c.production, texte: kwhCourt(c.production),
      info: `${libelle}\nProduction : ${f.kwh(c.production)}\nRendement : ${f.nombre(c.production_specifique, 1)} kWh/kWc` })), SOLAIRE)}`,
  { style: `border-top:4px solid ${SOLAIRE}` });
}

function carteFlux(e) {
  const jauges = [jauge("Autoconsommation", e.taux_autoconsommation, "de la production consommée sur place")];
  if (e.taux_autoproduction !== null) jauges.push(jauge("Autosuffisance", e.taux_autoproduction, "de la consommation venue des panneaux"));
  const schema = e.consommation !== null ? schemaFlux(e) : "";
  return carte(`<div class="en-question">Répartition sur la période</div>
    <div class="en-flux-corps${schema ? "" : " seul"}">${schema}<div class="en-jauges">${jauges.join("")}</div></div>`, { classe: "en-carte-flux", style: "border-top:4px solid var(--bleu)" });
}

function carteEconomies(e, mois) {
  const vendu = e.economies_vente > 0.005 ? ` et <b>${f.kwh(e.injection)}</b> de surplus vendus (${f.euros(e.economies_vente, 0)})` : "";
  const prixMoyen = e.autoconsommation ? e.economies_achat / e.autoconsommation : null;
  return carte(`<div class="en-question">Ce que ta production solaire a rapporté</div>
    <div class="en-montant en-gain">+${f.euros(e.economies, 0)}</div>
    <p class="en-phrase"><b>${f.kwh(e.autoconsommation)}</b> produits et consommés sur place, autant de moins à acheter${prixMoyen !== null ? ` (${f.euros(prixMoyen, 4)} le kWh en moyenne)` : ""}${vendu}.</p>
    <div class="en-etiquette">Mois par mois (€)</div>
    ${barresMois(mois.map(([cle, libelle, c]) => ({ cle, valeur: c.economies, texte: eurosCourt(c.economies),
      info: `${libelle}\nRapporté : ${f.euros(c.economies)}\nConsommé sur place : ${f.kwh(c.autoconsommation, 1)}` })), GAIN)}`,
  { classe: "baisse" });
}

function carteRemboursement(inv) {
  const part = Math.min(Math.max(inv.economise / inv.investi, 0), 1);
  let grand, phrase;
  if (inv.annees_restantes === 0) {
    grand = "Remboursés";
    phrase = `Les panneaux ont rapporté plus que leur prix depuis leur mise en service, le ${f.date(inv.depuis)}.`;
  } else if (inv.annees_restantes !== null) {
    grand = `${f.nombre(inv.annees_restantes, 1)}<small>${inv.annees_restantes < 2 ? "an" : "ans"}</small>`;
    phrase = `avant remboursement, au rythme des 365 derniers jours : <b>${f.euros(inv.annuelle, 0)}</b> par an.`;
  } else {
    grand = "—";
    phrase = "Pas encore d'estimation : il faut un an de production, pour que toutes les saisons comptent.";
  }
  const pied = [];
  if (inv.cout_kwh_solaire !== null) pied.push(`<span data-info="Investissement ÷ production attendue sur ${DUREE_VIE_ANS} ans, au rendement des 365 derniers jours.">Coût du kWh solaire sur ${DUREE_VIE_ANS} ans : <b>${f.euros(inv.cout_kwh_solaire, 3)}</b></span>`);
  return carte(`<div class="en-question">Retour sur investissement (${f.euros(inv.investi, 0)})</div>
    <div class="en-montant ${inv.annees_restantes !== null ? "en-gain" : ""}">${grand}</div>
    <p class="en-phrase">${phrase}</p>
    ${camembert([["récupérés", part, GAIN, `${f.euros(inv.economise)} depuis le ${f.date(inv.depuis)}`],
      ["restent à récupérer", 1 - part, "var(--rail)", f.euros(Math.max(inv.investi - inv.economise, 0))]],
    `Récupéré : ${f.euros(inv.economise)} sur ${f.euros(inv.investi, 0)}`)}
    ${pied.length ? `<div class="en-pied">${pied.join("")}</div>` : ""}`, { classe: inv.annees_restantes !== null ? "baisse" : "" });
}

export function ongletSynthese(b, debut, fin) {
  const e = energie(b, debut, fin);
  const groupes = parMois(b, debut, fin);
  const mois = moisLibelles(debut, fin, [...groupes.keys()]).map(([cle, libelle]) => [cle, libelle, groupes.get(cle)]);
  const cartes = [carteProduction(e, mois, b, debut, fin)];
  if (b.avecInj) {
    cartes.push(carteFlux(e), carteEconomies(e, mois));
    const inv = investissement(b);
    if (inv.investi) cartes.push(carteRemboursement(inv));
  }
  const autres = [];
  if (b.avecInj) {
    autres.push(["Consommée sur place", f.kwh(e.autoconsommation)], ["Injectée", f.kwh(e.injection)]);
    if (b.avecSout) autres.push(["Achetée au réseau", f.kwh(e.soutirage)], ["Consommation de la maison", f.kwh(e.consommation)]);
  }
  const meilleur = meilleurJour(b, debut, fin);
  if (meilleur) autres.push([`Meilleur jour (${f.dateCourte(meilleur[0])})`, f.kwh(meilleur[1], 1), `Le ${f.dateLongue(meilleur[0])}`]);
  if (e.pic) {
    const l = local(e.pic[0]);
    autres.push([`Meilleure heure (${f.dateCourte(l.jour)})`, f.kwh(e.pic[1], 2), `Le ${f.dateLongue(l.jour)}, de ${Math.floor(l.minute / 60)} h à ${Math.floor(l.minute / 60) + 1} h`]);
  }
  autres.push(["Heures mesurées", f.pct(e.couverture)]);
  return `<div class="en"><div class="en-grille">${cartes.join("")}</div>${secondaires(autres)}</div>
    ${depliant("Comment ces chiffres sont calculés", `<ul>
      <li><b>Autoconsommation</b> = production − injection, heure par heure : l'électricité des panneaux consommée par la maison. Le taux d'autoconsommation est sa part dans la production.</li>
      <li><b>Consommation de la maison</b> = achat au réseau + autoconsommation. L'<b>autosuffisance</b> est la part de cette consommation couverte par les panneaux.</li>
      <li><b>Rendement</b> : production par kWc installé (kWh/kWc), avec la puissance installée chaque jour.</li>
      <li><b>Ce que la production solaire rapporte</b> : chaque kWh consommé sur place vaut le prix TTC du kWh acheté à cette heure-là d'après votre contrat (heures creuses ou pleines, couleur du jour Tempo, changements de prix à leur date), et chaque kWh injecté le prix du kWh vendu. L'abonnement ne change pas.</li>
      <li><b>Retour sur investissement</b> : ce qui reste à récupérer ÷ ce que les panneaux ont rapporté sur les 365 derniers jours. Il ne dépend pas de la période choisie.</li>
      <li>Seules comptent les heures mesurées par tous les compteurs déposés.</li></ul>`, { id: "calcul" })}`;
}
