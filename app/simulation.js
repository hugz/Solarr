// Onglet « Agrandissement » : et avec plus de panneaux ? Les 365 derniers jours refaits avec une autre puissance
// installée (moteur/simulation.js), sans ou avec la batterie de l'onglet Batterie : production, autoconsommation,
// autosuffisance, ce que ça rapporte, en combien de temps l'ajout serait remboursé, et le projet complet (panneaux en
// plus et batterie ensemble).

import { avecBatterie, batterieParDefaut } from "../moteur/batterie.js";
import { energie, parMois } from "../moteur/indicateurs.js";
import { investiAu } from "../moteur/reglages.js";
import { kwcActuel, simuler } from "../moteur/simulation.js";
import { carte, SOLAIRE } from "./cartes.js";
import { alerte, depliant, legende, segments } from "./composants.js";
import * as f from "./format.js";
import { barresGroupees } from "./graphiques.js";
import { moisLibelles } from "./synthese.js";

export const SIMULE = "#c2610c";

/** Coût proposé pour `ajout` kWc (saisis en Wc) : le prix du Wc de l'installation actuelle, arrondi à 10 €. */
export function coutPropose(b, ajout) {
  const kwc = kwcActuel(b);
  return Math.round(((investiAu(b.reglages.panneaux, b.dernier_jour) / kwc) * ajout) / 10) * 10;
}

/** Réglages de la simulation par défaut : autant de kWc ajoutés qu'il y en a, au même prix du kWc. `kwc` : puissance
 * totale simulée ; `coutModifie` : coût saisi (sinon il suit la puissance ajoutée). */
export function simulationParDefaut(b) {
  const kwc = kwcActuel(b);
  return { kwc: Math.round(kwc * 2 * 100) / 100, cout: coutPropose(b, kwc), coutModifie: false };
}

const kwcTexte = (x) => f.wc(x);

function ecart(x, y, format) {
  const d = y - x;
  if (Math.abs(d) < 1e-9) return "=";
  return (d > 0 ? "+" : "−") + format(Math.abs(d));
}
const kwhTexte = (x) => `${f.nombre(x, 1).replace(/,0$/, "")} kWh`;

/** Autoconsommation mois par mois (Map clé → kWh), avec la batterie si `avec` (son énergie rendue s'y ajoute). */
function autoconsoParMois(b, debut, fin, avec) {
  const m = new Map([...parMois(b, debut, fin)].map(([k, c]) => [k, c.autoconsommation]));
  if (avec) for (const [k, c] of avec.sim.mois) m.set(k, (m.get(k) ?? 0) + c.decharge);
  return m;
}

export function ongletSimulation(etat, b, graphique) {
  if (!b.avecInj || !b.avecSout) {
    return alerte("info", "La simulation a besoin de la production, de l'injection et de l'achat au réseau : il manque l'un des trois (onglet <i>Réglages</i>).");
  }
  const s = etat.sim ?? (etat.sim = simulationParDefaut(b));
  const actuel = kwcActuel(b);
  const unAn = b.dernier_jour - b.premier_jour + 1 >= 365;
  const debut = unAn ? b.dernier_jour - 364 : b.premier_jour, fin = b.dernier_jour;
  const nbJours = fin - debut + 1;
  const parAn = (x) => (x * 365) / nbJours;
  const b2 = simuler(b, s.kwc, s.cout);
  // avec la batterie de l'onglet Batterie : la même dans les deux cas, son coût ne compte pas dans celui de l'ajout
  const avecBatt = etat.simBatterie === "avec";
  const batt = avecBatt ? etat.batt ?? (etat.batt = batterieParDefaut()) : null;
  const e1 = avecBatt ? avecBatterie(b, batt, debut, fin) : energie(b, debut, fin);
  const e2 = avecBatt ? avecBatterie(b2, batt, debut, fin) : energie(b2, debut, fin);
  const gainAn = parAn(e2.economies - e1.economies);
  const remboursement = s.cout > 0 && gainAn > 0 ? s.cout / gainAn : null;
  const sansBatt = avecBatt ? energie(b, debut, fin) : e1;

  const ajout = f.enW(s.kwc - actuel);
  const fige = (libelle, valeur) => `<div class="champ"><span class="libelle"><span>${libelle}</span></span><span class="nombre fige"><output aria-label="${libelle}">${f.nombre(f.enW(valeur))}</output><span>Wc</span></span></div>`;
  const choixBatterie = `<div class="choix-panneaux"><span class="libelle">Batterie</span>${segments("s-batterie",
    [["sans", "sans"], ["avec", etat.batt ? `avec celle de l'onglet Batterie (${kwhTexte(etat.batt.capacite)})` : "avec celle de l'onglet Batterie"]],
    avecBatt ? "avec" : "sans", "Batterie dans la simulation")}</div>`;
  const champs = `<div class="champs-simulation champs-agrandissement">
    ${fige("Puissance actuelle", actuel)}<span class="operateur" aria-hidden="true">+</span>
    <label class="champ"><span class="libelle"><span>Puissance ajoutée</span></span><span class="nombre"><input type="number" inputmode="numeric" step="10" min="1" value="${ajout}" data-champ="s-ajout" aria-label="Puissance ajoutée en watts-crête"><span>Wc</span></span></label>
    <span class="operateur" aria-hidden="true">=</span>${fige("Nouvelle puissance totale", s.kwc)}
    <label class="champ cout-ajout"><span class="libelle"><span>Coût de l'ajout</span></span><span class="nombre"><input type="number" inputmode="decimal" step="10" min="0" value="${s.cout}" data-champ="s-cout" aria-label="Coût de l'ajout en euros"><span>€</span></span></label>
  </div>
  ${legende(`Puissance actuelle : celle de vos réglages. Coût proposé : ce que vous a coûté chaque Wc installé (${f.euros(investiAu(b.reglages.panneaux, b.dernier_jour) / f.enW(actuel), 2)}) multiplié par les Wc ajoutés${s.coutModifie ? " (vous l'avez remplacé)" : " ; à remplacer par un vrai devis"}.`)}
  ${choixBatterie}
  ${avecBatt ? legende(`Batterie de ${kwhTexte(batt.capacite)} utiles (${f.euros(batt.cout, 0)}, réglages de l'onglet <i>Batterie</i>), dans les deux cas : la comparaison montre ce que les panneaux en plus rapportent quand la batterie est là. Une partie du surplus en plus est gardée pour le soir au lieu de partir sur le réseau.`) : ""}`;

  let resultat;
  if (s.kwc <= actuel) {
    resultat = alerte("info", "Indiquer une puissance ajoutée plus grande que zéro.");
  } else {
    const titre = (kwc) => `${kwcTexte(kwc)}${avecBatt ? " + batterie" : ""}`;
    const lignes = [
      ["Production", e1.production, e2.production, (x) => f.kwh(x)],
      [avecBatt ? "Consommée sur place (directement ou par la batterie)" : "Consommée sur place", e1.autoconsommation, e2.autoconsommation, (x) => f.kwh(x)],
      ["Injectée (surplus)", e1.injection, e2.injection, (x) => f.kwh(x)],
      ["Achetée au réseau", e1.soutirage, e2.soutirage, (x) => f.kwh(x)],
      ["Autoconsommation", e1.taux_autoconsommation, e2.taux_autoconsommation, (x) => f.pct(x), (x) => `${f.nombre(x * 100, 1)} pts`],
      ["Autosuffisance", e1.taux_autoproduction, e2.taux_autoproduction, (x) => f.pct(x), (x) => `${f.nombre(x * 100, 1)} pts`],
      ["Rapporté", e1.economies, e2.economies, (x) => f.euros(x, 0)],
    ];
    const tableauHtml = `<div class="tableau-defile"><table class="tableau comparaison"><thead><tr><th></th><th>Aujourd'hui (${titre(actuel)})</th><th>Simulé (${titre(s.kwc)})</th><th>Écart</th></tr></thead><tbody>`
      + lignes.map(([t, x, y, fmt, fmtEcart]) => `<tr><td>${t}</td><td>${fmt(x)}</td><td><b>${fmt(y)}</b></td><td>${ecart(x, y, fmtEcart ?? fmt)}</td></tr>`).join("") + "</tbody></table></div>";
    const grand = (r) => (r === null ? "—" : `${f.nombre(r, 1)}<small>${r < 2 ? "an" : "ans"}</small>`);
    const perdu = e2.injection - e1.injection;
    let cartes = `${carte(`<div class="en-question">L'ajout rapporterait en plus${avecBatt ? ", avec la batterie" : ""}</div>
        <div class="en-montant en-gain">+${f.euros(gainAn, 0)}<small>par an</small></div>
        <p class="en-phrase">Sur ${unAn ? "les 365 derniers jours" : `les ${nbJours} jours mesurés`}, <b>${f.kwh(e2.autoconsommation - e1.autoconsommation)}</b> de plus consommés sur place ; <b>${f.kwh(perdu)}</b> de plus partiraient sur le réseau${b.reglages.prix_vente.some((p) => p.prix > 0) ? "" : ", sans être payés"}.</p>`, { classe: "baisse" })}
      ${carte(`<div class="en-question">L'ajout (${f.euros(s.cout, 0)}) serait remboursé en</div>
        <div class="en-montant ${remboursement !== null ? "en-gain" : ""}">${grand(remboursement)}</div>
        <p class="en-phrase">${remboursement === null ? "Rien à rembourser, ou rien de gagné." : "au rythme de ce qu'il rapporterait en plus chaque année."}</p>`, { classe: remboursement !== null ? "baisse" : "" })}`;
    if (avecBatt) { // le projet complet : panneaux en plus et batterie, comparés à aujourd'hui sans batterie
      const coutTotal = s.cout + batt.cout;
      const gainTotal = parAn(e2.economies - sansBatt.economies);
      const rTotal = coutTotal > 0 && gainTotal > 0 ? coutTotal / gainTotal : null;
      const ok = rTotal !== null && rTotal <= batt.duree;
      cartes += carte(`<div class="en-question">Panneaux en plus et batterie, ensemble (${f.euros(coutTotal, 0)})</div>
        <div class="en-double"><div><div class="en-etiquette">Rapporteraient</div><div class="en-montant en-gain">+${f.euros(gainTotal, 0)}<small>par an</small></div></div>
        <div><div class="en-etiquette">Remboursés en</div><div class="en-montant ${ok ? "en-gain" : "en-hausse"}">${grand(rTotal)}</div></div></div>
        <p class="en-phrase">Par rapport à aujourd'hui (${kwcTexte(actuel)}, sans batterie) : ce que rapporteraient les deux achats ensemble, et en combien de temps ils seraient remboursés${rTotal === null ? "" : ok ? `, avant la fin de vie de la batterie (${batt.duree} ans)` : `, <b>après</b> la fin de vie de la batterie (${batt.duree} ans)`}.</p>`, { classe: ok ? "baisse" : "hausse" });
    }
    resultat = `<div class="en"><div class="en-cartes">${cartes}</div></div>${tableauHtml}`;
    const m1 = autoconsoParMois(b, debut, fin, avecBatt ? e1 : null), m2 = autoconsoParMois(b2, debut, fin, avecBatt ? e2 : null);
    const mois = moisLibelles(debut, fin, [...m1.keys()]);
    graphique("s-mois", (largeur) => barresGroupees(largeur, {
      categories: mois.map(([, l]) => ({ lignes: l.split(" ") })), titreY: "kWh", hauteur: 300,
      series: [
        { nom: "aujourd'hui", couleur: SOLAIRE, valeurs: mois.map(([k]) => m1.get(k)), infos: mois.map(([k, l]) => `${l}\nAujourd'hui : ${f.kwh(m1.get(k), 1)} consommés sur place`) },
        { nom: "simulé", couleur: SIMULE, valeurs: mois.map(([k]) => m2.get(k)), infos: mois.map(([k, l]) => `${l}\nSimulé : ${f.kwh(m2.get(k), 1)} consommés sur place`) },
      ] }));
    resultat += `<h4>Consommée sur place, mois par mois</h4>
      <div class="legende-graphique"><span><i style="background:${SOLAIRE}"></i>aujourd'hui (${titre(actuel)})</span><span><i style="background:${SIMULE}"></i>simulé (${titre(s.kwc)})</span></div>
      <div data-graphique="s-mois"></div>
      ${legende(avecBatt ? "Avec la batterie, une partie du surplus de la journée sert le soir : les panneaux en plus sont mieux utilisés." : "L'été, la maison consomme déjà presque tout ce qu'elle peut prendre aux panneaux : la production en plus part surtout sur le réseau. L'hiver, elle sert davantage.")}`;
  }
  return `<h2>Et avec plus de panneaux ?</h2>
    ${legende(`Les ${unAn ? "365 derniers jours" : `${nbJours} jours mesurés`} (du ${f.date(debut)} au ${f.date(fin)}, quelle que soit la période de l'en-tête : un gain par an demande toutes les saisons), refaits comme si la puissance avait été plus grande, avec la même consommation et le même soleil.`)}
    ${unAn ? "" : alerte("attention", "Moins d'un an de mesures : les saisons manquantes ne comptent pas, le résultat par an est une extrapolation.")}
    ${champs}${resultat}
    ${depliant("Comment la simulation est faite", `<ul>
      <li>Chaque heure, la production mesurée est multipliée par la puissance simulée ÷ la puissance installée ce jour-là (un panneau de plus produit comme les autres : même orientation, même ombre).</li>
      <li>La consommation de la maison ne change pas. La production en plus sert d'abord ce qui était acheté au réseau dans la même heure ; le reste est injecté.</li>
      <li>Avec la batterie : la même batterie (onglet <i>Batterie</i>) est simulée heure par heure avec les panneaux d'aujourd'hui et avec les panneaux agrandis ; l'écart entre les deux est ce que rapporte l'ajout. La carte « ensemble » compare les panneaux agrandis avec batterie à aujourd'hui sans batterie, pour le coût des deux achats.</li>
      <li>Limite : au sein d'une heure, production et consommation ne tombent pas forcément au même moment ; la simulation compte comme si elles se rencontraient au mieux. L'autoconsommation simulée est donc un plafond, un peu optimiste.</li>
      <li>Prix du kWh acheté et vendu : ceux de votre contrat et des réglages, heure par heure et aux mêmes dates.</li></ul>`, { id: "calcul-simulation" })}`;
}
