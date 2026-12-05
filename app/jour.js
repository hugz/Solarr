// Onglet « Jour par jour » : une semaine, une barre par jour (production : consommée sur place, injectée), en kWh ou en
// € (ce que la production a rapporté : kWh consommés sur place × prix du kWh acheté à cette heure-là, kWh injectés ×
// prix de vente) ; clic sur un jour : son détail heure par heure et ses totaux. La semaine affichée au départ est la
// dernière de la période de l'en-tête ; on peut ensuite aller dans toutes les données.

import { indices } from "../moteur/bilan.js";
import { parJour } from "../moteur/indicateurs.js";
import { prixAu } from "../moteur/reglages.js";
import { HEURE, iso, jourSemaine, local } from "../moteur/temps.js";
import { GAIN, INJECTION, RESEAU, SOLAIRE } from "./cartes.js";
import { alerte, bouton, champDate, legende, segments } from "./composants.js";
import * as f from "./format.js";
import { barresEmpilees } from "./graphiques.js";

/** Lundi de la semaine du jour (ou le premier jour de données, s'il est plus tard). */
export const lundiDe = (n, premier) => Math.max(n - jourSemaine(n), premier);

/** Lundi de la dernière semaine dont le dimanche est dans [premier, dernier] ; à défaut, celle du dernier jour. */
export function derniereSemaineComplete(premier, dernier) {
  const dimanche = dernier - ((jourSemaine(dernier) + 1) % 7);
  return lundiDe(dimanche - 6 >= premier ? dimanche : dernier, premier);
}

const dateJour = (n) => `${f.JOURS_COURTS[jourSemaine(n)]} ${f.dateCourte(n)}`;
const complet = (c) => c.heures_completes === c.heures_totales;
const VENDU = "#9fd8b4"; // € du surplus vendu : vert plus clair que celui de l'électricité non achetée

/** `debut`, `fin` : la période de l'en-tête ; la semaine de départ en est la dernière (et suit ses changements). */
export function ongletJour(etat, b, graphique, debut, fin) {
  const premier = b.premier_jour, dernier = b.dernier_jour;
  const cle = `${debut}-${fin}`;
  if (etat.semainePeriode !== cle || !(etat.semaine >= premier && etat.semaine <= dernier)) {
    etat.semainePeriode = cle;
    etat.semaine = derniereSemaineComplete(Math.max(debut, premier), Math.min(fin, dernier));
    etat.jourChoisi = null;
  }
  const enEuros = b.avecInj && etat.jourUnite === "€";
  const lundi = etat.semaine - jourSemaine(etat.semaine);
  const dimanche = lundi + 6;
  const jours = parJour(b, Math.max(lundi, premier), Math.min(dimanche, dernier));
  const liste = Array.from({ length: 7 }, (_, k) => [lundi + k, jours.get(lundi + k) ?? null]);
  const avecDonnees = liste.filter(([, c]) => c && c.heures_completes);
  let choisi = etat.jourChoisi;
  if (!avecDonnees.some(([j]) => iso(j) === choisi)) choisi = avecDonnees.length ? iso(avecDonnees.at(-1)[0]) : null;
  etat.jourChoisi = choisi;

  const categories = liste.map(([j]) => ({ lignes: dateJour(j).split(" "), cle: iso(j) }));
  const val = (fn) => liste.map(([, c]) => (c && c.heures_completes ? fn(c) : null));
  const info = (fn) => liste.map(([j, c]) => (c ? `${dateJour(j)}\n${fn(c)}` : ""));
  let series;
  if (enEuros) {
    series = [{ couleur: GAIN, valeurs: val((c) => c.economies_achat), infos: info((c) => `Électricité non achetée : ${f.euros(c.economies_achat)} (${f.kwh(c.autoconsommation, 2)} consommés sur place)`) },
      { couleur: VENDU, valeurs: val((c) => c.economies_vente), infos: info((c) => `Surplus vendu : ${f.euros(c.economies_vente)} (${f.kwh(c.injection, 2)} injectés)`) }];
  } else if (b.avecInj) {
    series = [{ couleur: SOLAIRE, valeurs: val((c) => c.autoconsommation), infos: info((c) => `Consommée sur place : ${f.kwh(c.autoconsommation, 2)}`) },
      { couleur: INJECTION, valeurs: val((c) => c.injection), infos: info((c) => `Injectée : ${f.kwh(c.injection, 2)}`) }];
  } else {
    series = [{ couleur: SOLAIRE, valeurs: val((c) => c.production), infos: info((c) => `Production : ${f.kwh(c.production, 2)}`) }];
  }
  const texte = (c) => (enEuros ? f.nombre(c.economies, 2) : f.nombre(c.production, 1));
  graphique("jour-semaine", (largeur) => barresEmpilees(largeur, { categories, series, titreY: enEuros ? "€" : "kWh", hauteur: 340, action: "jour", choisi,
    textes: liste.map(([, c]) => (c && c.heures_completes ? texte(c) + (complet(c) ? "" : "*") : "—")) }));

  const total = avecDonnees.reduce((s, [, c]) => s + (enEuros ? c.economies : c.production), 0);
  const incomplet = avecDonnees.some(([, c]) => !complet(c));
  const detail = choisi ? detailJour(b, avecDonnees.find(([j]) => iso(j) === choisi), graphique, enEuros) : alerte("info", "Aucune production mesurée cette semaine.");
  const choixUnite = b.avecInj ? `<div class="choix-unite">${segments("j-unite", [["kWh", "kWh"], ["€", "€"]], enEuros ? "€" : "kWh", "Unité")}</div>` : "";
  const explication = enEuros
    ? `Ce que la production a rapporté chaque jour : <b style="color:${GAIN}">électricité non achetée</b> en bas (kWh consommés sur place × prix du kWh de votre contrat à cette heure-là), <b>surplus vendu</b> (plus clair) au-dessus. `
    : b.avecInj ? `Production de chaque jour : <b style="color:${SOLAIRE}">consommée sur place</b> en bas, <b>injectée</b> (plus clair) au-dessus. ` : "Production de chaque jour. ";
  return `<div class="semaine">
      ${bouton("", "semaine", { valeur: -7, ico: "gauche", titre: "Semaine précédente", inactif: lundi <= premier, classe: "carre" })}
      ${champDate("j-date", "Semaine du", Math.max(lundi, premier), premier, dernier, { ouvert: etat.calendrier, semaine: true, aide: "Au départ, la dernière semaine de la période choisie en haut. Choisir n'importe quel jour : la semaine qui le contient s'affiche (du lundi au dimanche)." })}
      ${bouton("", "semaine", { valeur: 7, ico: "droite", titre: dimanche < dernier ? "Semaine suivante" : `Pas de données après le ${f.date(dernier)}`, inactif: dimanche >= dernier, classe: "carre" })}
    </div>
    <div class="titre-et-choix"><h3>Du lundi ${f.date(lundi)} au dimanche ${f.date(dimanche)} : ${enEuros ? `${f.euros(total)} rapportés` : `${f.kwh(total, 1)} produits`}${incomplet ? "*" : ""}</h3>${choixUnite}</div>
    <div class="jour-grille"><div><div data-graphique="jour-semaine"></div>
      ${legende(explication + "Clic sur un jour : son détail heure par heure s'affiche à côté."
        + (incomplet ? " * Journée incomplète : des heures manquent dans les mesures. « — » : aucune donnée." : ""))}</div>
    <div>${detail}</div></div>`;
}

/** Le jour cliqué : production (ou ce qu'elle a rapporté) en grand, détail heure par heure, puis les totaux. */
function detailJour(b, [j, c], graphique, enEuros) {
  const [i0, i1] = indices(b, j, j);
  const vente = prixAu(b.reglages.prix_vente, j);
  const heures = [];
  for (let i = i0; i < i1; i++) {
    const ok = b.complet[i];
    const auto = ok && b.avecInj ? Math.max(0, b.prod[i] - b.inj[i]) : null;
    heures.push({ t: b.h0 + i * HEURE, ok, prod: ok ? b.prod[i] : null, auto, inj: ok && b.avecInj ? b.inj[i] : null,
      conso: ok && b.avecInj && b.avecSout ? b.sout[i] + auto : null, prix: b.achat[i] });
  }
  const libelle = (h) => `${Math.floor(local(h.t).minute / 60)} h`;
  const categories = heures.map((h, k) => ({ lignes: [k % 3 === 0 ? libelle(h).replace(" ", "") : ""], cle: String(h.t) }));
  const quand = (h) => `${libelle(h)} – ${Math.floor(local(h.t + HEURE).minute / 60) || 24} h`;
  let series, ligne = null;
  if (enEuros) {
    series = [{ couleur: GAIN, valeurs: heures.map((h) => (h.ok ? h.auto * h.prix : null)), infos: heures.map((h) => `${quand(h)}\nÉlectricité non achetée : ${f.euros(h.auto * h.prix, 3)}\n${f.kwh(h.auto, 2)} à ${f.euros(h.prix, 4)} le kWh`) },
      { couleur: VENDU, valeurs: heures.map((h) => (h.ok ? h.inj * vente : null)), infos: heures.map((h) => `${quand(h)}\nSurplus vendu : ${f.euros(h.inj * vente, 3)}`) }];
  } else if (b.avecInj) {
    series = [{ couleur: SOLAIRE, valeurs: heures.map((h) => h.auto), infos: heures.map((h) => `${quand(h)}\nConsommée sur place : ${f.kwh(h.auto, 2)}`) },
      { couleur: INJECTION, valeurs: heures.map((h) => h.inj), infos: heures.map((h) => `${quand(h)}\nInjectée : ${f.kwh(h.inj, 2)}`) }];
    if (b.avecSout) ligne = { couleur: RESEAU, valeurs: heures.map((h) => h.conso), infos: heures.map((h) => `${quand(h)}\nConsommation de la maison : ${f.kwh(h.conso, 2)}`) };
  } else {
    series = [{ couleur: SOLAIRE, valeurs: heures.map((h) => h.prod), infos: heures.map((h) => `${quand(h)}\nProduction : ${f.kwh(h.prod, 2)}`) }];
  }
  graphique("jour-heures", (largeur) => barresEmpilees(largeur, { categories, series, ligne, titreY: enEuros ? "€" : "kWh", hauteur: 230, finesse: 0.8 }));
  let lignes;
  if (enEuros) {
    lignes = [["Électricité non achetée", f.euros(c.economies_achat), GAIN, `${f.kwh(c.autoconsommation, 2)} consommés sur place`],
      ["Surplus vendu", f.euros(c.economies_vente), VENDU, `${f.kwh(c.injection, 2)} injectés`]];
    if (c.autoconsommation > 0) lignes.push(["Prix moyen du kWh non acheté", f.euros(c.economies_achat / c.autoconsommation, 4), RESEAU, "d'après votre contrat, heure par heure"]);
  } else {
    lignes = [["Production", f.kwh(c.production, 2), SOLAIRE]];
    if (b.avecInj) lignes.push(["Consommée sur place", f.kwh(c.autoconsommation, 2), SOLAIRE], ["Injectée", f.kwh(c.injection, 2), INJECTION]);
    if (b.avecInj && b.avecSout) lignes.push(["Achetée au réseau", f.kwh(c.soutirage, 2), RESEAU], ["Consommation de la maison", f.kwh(c.consommation, 2), RESEAU]);
  }
  const taux = [];
  if (c.taux_autoconsommation !== null) taux.push(`autoconsommation <b>${f.pct(c.taux_autoconsommation)}</b>`);
  if (c.taux_autoproduction !== null) taux.push(`autosuffisance <b>${f.pct(c.taux_autoproduction)}</b>`);
  if (!enEuros && c.economies !== null) taux.push(`rapporté <b>${f.euros(c.economies)}</b>`);
  if (enEuros) taux.push(`production <b>${f.kwh(c.production, 2)}</b>`);
  const legendes = enEuros
    ? `<div class="legende-graphique"><span><i style="background:${GAIN}"></i>électricité non achetée</span><span><i style="background:${VENDU}"></i>surplus vendu</span></div>`
    : ligne ? `<div class="legende-graphique"><span><i style="background:${SOLAIRE}"></i>consommée sur place</span><span><i style="background:${INJECTION}"></i>injectée</span><span><i style="background:${RESEAU};height:3px"></i>consommation de la maison</span></div>` : "";
  const couleur = enEuros ? GAIN : SOLAIRE;
  return `<div class="en"><div class="en-carte en-jour" style="border-top:4px solid ${couleur}">
    <div class="en-question">${f.esc(f.majuscule(f.dateLongue(j)))}</div>
    <div class="en-montant${enEuros ? " en-gain" : ""}">${enEuros ? `+${f.euros(c.economies)}` : f.kwh(c.production, 2)}${complet(c) ? "" : "*"}<small>${enEuros ? "rapportés" : "produits"}</small></div>
    <div data-graphique="jour-heures"></div>
    ${legendes}
    <div class="en-jour-lignes">${lignes.map(([t, v, coul, sous]) => `<div class="en-jour-ligne"><i style="background:${coul}"></i><div><b>${t}</b>${sous ? `<small>${sous}</small>` : ""}</div><div class="v"><b>${v}</b></div></div>`).join("")}</div>
    ${taux.length ? `<p class="en-note">${taux.join(" · ")}</p>` : ""}
    ${complet(c) ? "" : `<p class="en-note">* Journée incomplète : ${c.heures_completes} heure(s) mesurée(s) sur ${c.heures_totales}.</p>`}
  </div></div>`;
}
