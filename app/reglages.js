// Onglet « Réglages » : les panneaux, les contrats et les prix, les compteurs et leur rôle, les boutons (modifier,
// effacer), le thème.

import { roleDe } from "../moteur/bilan.js";
import { CATALOGUE } from "../moteur/catalogue.js";
import { textePlage } from "../moteur/offres.js";
import { AUTRE, JOURS_CHOISIS } from "../moteur/prix.js";
import { ROLES } from "../moteur/reglages.js";
import { etendue } from "../moteur/series.js";
import { jourLocal } from "../moteur/temps.js";
import { alerte, bouton, legende, radios } from "./composants.js";
import * as f from "./format.js";

export const THEMES = [["appareil", "Comme l'appareil"], ["clair", "Clair"], ["sombre", "Sombre"]];

const kwc = (x) => f.wc(x);

function prix(liste, vide) {
  if (!liste.length) return vide;
  return liste.map((p, i) => `${f.euros(p.prix, 4)}/kWh${p.depuis === null ? (liste.length > 1 ? " au début" : "") : ` à partir du ${f.date(p.depuis)}`}${i < liste.length - 1 ? " ; " : ""}`).join("");
}

function contrat(c, i, liste) {
  const quand = c.depuis === null ? (liste.length > 1 ? "Au début" : "Depuis le début") : `À partir du ${f.date(c.depuis)}`;
  if (c.offre === AUTRE) return `<li>${quand} : <b>autre fournisseur</b>, ${f.euros(c.prix, 4)}/kWh</li>`;
  const o = CATALOGUE.get(c.offre);
  const hc = c.heures_creuses;
  let detail = "";
  if (o.suit_le_compteur) {
    detail = hc === null ? ", heures creuses 22 h – 6 h (supposées)"
      : hc.plages_ete ? `, heures creuses ${hc.plages.map(textePlage).join(" + ")} l'hiver, ${hc.plages_ete.map(textePlage).join(" + ")} l'été`
        : `, heures creuses ${hc.plages.map(textePlage).join(" + ")}`;
  }
  if (o.calendrier?.nom === "week_end_plus") detail += `, jour choisi : ${JOURS_CHOISIS[c.jour_choisi]}`;
  return `<li>${quand} : <b>${f.esc(o.nom_complet)}</b>, ${c.puissance_kva} kVA${f.esc(detail)}</li>`;
}

export function ongletReglages(etat, b, compteurs, theme) {
  const r = b.reglages;
  const etapes = r.panneaux.map((e, i) => `<li>${i === 0 ? "Mise en service" : "Agrandissement"} le <b>${f.date(e.depuis)}</b> : `
    + `${i === 0 ? "" : `+${kwc(e.kwc - r.panneaux[i - 1].kwc)}, en tout `}<b>${kwc(e.kwc)}</b>, ${f.euros(e.cout, 0)}</li>`).join("");
  const lignes = compteurs.map((c) => {
    const e = etendue(c.serie);
    const bo = r.bornes[c.id];
    const utilise = bo ? ` · utilisé${bo.du !== null ? ` à partir du ${f.date(bo.du)}` : ""}${bo.au !== null ? ` jusqu'au ${f.date(bo.au)}` : ""}` : "";
    return `<li><b>${f.esc(ROLES[roleDe(c, r)])}</b> : ${f.esc(c.nom)}${c.origine === "linky" ? "" : " (Home Assistant)"}, `
      + `${e ? `du ${f.date(jourLocal(e[0]))} au ${f.date(jourLocal(e[1] - 1))}` : "aucune mesure"}${utilise}</li>`;
  }).join("");
  const m = etat.tarifs?.maj;
  const maj = r.contrats.some((c) => c.offre !== AUTRE)
    ? legende(`Prix des tarifs EDF publiés par la CRE, couleurs Tempo (RTE) et jours EJP${m?.date ? ` : mis à jour le ${f.date(jourLocal(Date.parse(m.date)))}` : " : pas encore téléchargés"}. Les prix changent à leurs dates, l'abonnement n'est pas compté.`)
    : "";
  return `<h2>Vos réglages</h2>
    <h4>Panneaux</h4><ul>${etapes}</ul>
    <h4>Contrat d'électricité</h4><ul>${r.contrats.map(contrat).join("")}</ul>
    ${maj}
    <h4>Surplus</h4><ul><li>Vendu : <b>${prix(r.prix_vente, "0 € (surplus injecté sans être payé)")}</b></li></ul>
    <h4>Compteurs</h4><ul>${lignes}</ul>
    ${legende(`Analyse du ${f.date(b.premier_jour)} au ${f.date(b.dernier_jour)} : jours entiers mesurés par tous les compteurs, à partir de la mise en service.`)}
    <div class="navigation" style="justify-content:flex-start;flex-wrap:wrap">
      ${bouton("Modifier les réglages ou ajouter des fichiers", "modifier", { type: "primaire", ico: "modifier" })}
      ${bouton("Effacer mes données de ce navigateur", "effacer", { ico: "effacer" })}</div>
    ${legende("Réglages et mesures sont gardés seulement dans ce navigateur. Les effacer ramène à l'assistant.")}
    ${etat.refus ? alerte("attention", "Ce navigateur refuse de garder les données (navigation privée, stockage plein ou bloqué) : il faudra redéposer les fichiers à la prochaine visite.") : ""}
    <h3>Affichage</h3>
    ${radios("theme", "Thème", THEMES, theme, { horizontal: true, aide: "Propre à ce navigateur. S'applique tout de suite." })}`;
}
