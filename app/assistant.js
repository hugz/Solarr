// L'assistant du début, en trois écrans : les fichiers (exports de Home Assistant, fichier Solarr, courbe du
// Linky), les panneaux (mise en service, agrandissements, coût), le contrat d'électricité (offre EDF, puissance,
// heures creuses, ou prix d'un autre fournisseur ; un par période) et le prix de vente du surplus. Une colonne
// centrée ; dans un cadre, ce qu'il y a à remplir ; dessous, les boutons. Il sert aussi à modifier les réglages
// (pré-rempli).

import { CATALOGUE } from "../moteur/catalogue.js";
import { FORMATS, lireFichier } from "../moteur/formats/index.js";
import { lirePlage, segments as segmentsPlage } from "../moteur/offres.js";
import { AUTRE, JOURS_CHOISIS, PUISSANCES } from "../moteur/prix.js";
import { NOM_FORMAT } from "../moteur/formats/solarr.js";
import { ROLES, lire as lireReglages } from "../moteur/reglages.js";
import { etendue, fusionner } from "../moteur/series.js";
import { iso, jourLocal } from "../moteur/temps.js";
import { alerte, bouton, caseACocher, champDate, depliant, legende, liste } from "./composants.js";
import * as f from "./format.js";
import { icone } from "./icones.js";

export const PRIX_DEFAUT = 0.2;
/** Au-delà (36 000 Wc), une puissance de maison est sans doute mille fois trop grande : saisie en W dans un ancien
 * champ en kWc (signalé, avec un bouton pour corriger). */
export const KWC_PLAUSIBLE = 36;
export const phraseWc = (kwc) => `Puissance des panneaux : <b>${f.wc(kwc)}</b>, mille fois trop pour une maison ? Pour deux panneaux de 500 Wc, c'est 1 000 Wc.`;
const DEMI_HEURES = Array.from({ length: 48 }, (_, k) => `${String(Math.floor(k / 2)).padStart(2, "0")}:${k % 2 ? "30" : "00"}`);
const enHeure = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Contrat de l'assistant : les plages d'heures creuses en texte, modifiables ligne par ligne. */
export function nouveauContrat(depuis = null, modele = null) {
  if (modele) return { ...modele, depuis, hiver: modele.hiver.map((p) => [...p]), ete: modele.ete.map((p) => [...p]) };
  return { depuis, offre: "base", puissance_kva: 6, saison: false, hiver: [["22:00", "06:00"]], ete: [["22:00", "06:00"]], jour_choisi: "mer", prix: PRIX_DEFAUT };
}

function contratSaisi(c) {
  const x = nouveauContrat(c.depuis);
  x.offre = c.offre;
  if (c.offre === AUTRE) return { ...x, prix: c.prix };
  const hc = c.heures_creuses;
  const lignes = (plages) => plages.map(([d, fn]) => [enHeure(d), enHeure(fn)]);
  return { ...x, puissance_kva: c.puissance_kva, jour_choisi: c.jour_choisi, saison: Boolean(hc?.plages_ete),
    hiver: hc ? lignes(hc.plages) : x.hiver, ete: hc ? lignes(hc.plages_ete ?? hc.plages) : x.ete };
}
const aujourdhui = () => jourLocal(Date.now());
export const DATE_MIN = 10957; // 01/01/2000

/** État neuf de l'assistant, pré-rempli avec les réglages et les compteurs gardés s'il y en a. */
export function nouvelAssistant(reglages = null, compteurs = []) {
  const a = {
    etape: 1, compteurs: compteurs.map((c) => ({ ...c })), fichiers: [], roles: {}, bornes: {}, attente: null,
    panneaux: [], contrats: [nouveauContrat()], vente: [{ depuis: null, prix: 0 }],
  };
  if (reglages) {
    a.panneaux = reglages.panneaux.map((e) => ({ ...e }));
    a.contrats = reglages.contrats.map(contratSaisi);
    a.vente = reglages.prix_vente.length ? reglages.prix_vente.map((p) => ({ ...p })) : [{ depuis: null, prix: 0 }];
    a.roles = { ...reglages.roles };
    a.bornes = Object.fromEntries(Object.entries(reglages.bornes ?? {}).map(([k, v]) => [k, { ...v }]));
  }
  return a;
}

export const roleDe = (a, c) => a.roles[c.id] ?? c.role;

/** Premier jour mesuré par les compteurs de production (pour pré-remplir la mise en service). */
export function debutProduction(a) {
  const debuts = a.compteurs.filter((c) => roleDe(a, c) === "production").map((c) => etendue(c.serie)).filter(Boolean).map((e) => jourLocal(e[0]));
  return debuts.length ? Math.min(...debuts) : null;
}

// --- Fichiers -----------------------------------------------------------------------------------------------

/** Ajoute le contenu d'un fichier aux compteurs de l'assistant (deux exports d'un même compteur se complètent).
 * `zone` : la zone de dépôt (production, injection, reseau) ; un fichier d'un seul compteur y prend ce rôle (la courbe
 * du Linky reste toujours la consommation depuis le réseau) ; un fichier de plusieurs compteurs (export Home
 * Assistant, fichier Solarr) garde les rôles devinés. Un fichier Solarr alors que des compteurs « solarr » existent
 * déjà : il est mis en attente, l'écran demande s'il faut remplacer les données Solarr (un fichier corrigé doit pouvoir
 * faire baisser une valeur, ce que la fusion ne fait pas). */
export function ajouterFichier(a, nom, octets, zone = null) {
  const r = lireFichier(nom, octets);
  if (r.erreur) {
    a.fichiers.push({ nom, erreur: r.erreur, zone });
    return;
  }
  if (r.compteurs.some((c) => c.origine === "solarr") && a.compteurs.some((c) => c.origine === "solarr")) {
    a.attente = { nom, r, zone };
    return;
  }
  integrer(a, nom, r, zone);
}

function integrer(a, nom, r, zone) {
  const messages = [...r.messages];
  if (zone && r.compteurs.length === 1) {
    const c = r.compteurs[0];
    if (c.origine === "linky" && zone !== "reseau") messages.push("La courbe du Linky mesure la consommation depuis le réseau : classée dans cette zone.");
    else a.roles[c.id] = zone;
  } else if (zone && r.compteurs.length > 1) {
    messages.push("Plusieurs compteurs dans ce fichier : chacun est classé d'après son nom, à son étape ; vérifiez leur rôle.");
  }
  for (const c of r.compteurs) {
    const deja = a.compteurs.find((x) => x.id === c.id);
    if (deja) deja.serie = fusionner(deja.serie, c.serie);
    else a.compteurs.push(c);
  }
  a.fichiers.push({ nom, format: r.format, compteurs: r.compteurs.map((c) => c.id), messages, zone });
}

/** Réponse à « Remplacer les données Solarr existantes ? ». Oui : les compteurs « solarr » sont retirés (leur rôle et
 * leurs dates choisis restent), puis le nouveau fichier est ajouté. */
export function repondreRemplacement(a, oui) {
  const x = a.attente;
  a.attente = null;
  if (!x || !oui) return;
  a.compteurs = a.compteurs.filter((c) => c.origine !== "solarr");
  integrer(a, x.nom, x.r, x.zone);
  a.fichiers.at(-1).remplace = true;
}

/** Retire un compteur ; le message d'un fichier disparaît quand tous ses compteurs sont retirés. */
export function retirerCompteur(a, id) {
  a.compteurs = a.compteurs.filter((c) => c.id !== id);
  delete a.roles[id];
  delete a.bornes[id];
  a.fichiers = a.fichiers.filter((x) => x.erreur || x.compteurs.some((k) => a.compteurs.some((c) => c.id === k)));
}

/** Avant un nouveau dépôt : les messages d'erreur des dépôts précédents ne servent plus. */
export function oublierErreurs(a) {
  a.fichiers = a.fichiers.filter((x) => !x.erreur);
}

// --- Saisie -------------------------------------------------------------------------------------------------

/** Plages saisies → {plages (texte), problemes}. Une plage peut passer minuit (23:00 → 07:00). */
export function lireTableau(lignes) {
  const plages = [], problemes = [];
  for (const [d, fn] of lignes) {
    if (!d || !fn) continue;
    if (d === fn) {
      problemes.push(`Heures creuses ${d}-${fn} : plage vide.`);
      continue;
    }
    plages.push(lirePlage(`${d}-${fn}`));
  }
  const couvertes = plages.flatMap((p) => segmentsPlage(p).flatMap(([x, y]) => Array.from({ length: (y - x) / 30 }, (_, k) => x + 30 * k)));
  if (couvertes.length !== new Set(couvertes).size) problemes.push("Heures creuses : deux plages se chevauchent.");
  plages.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  return { plages: plages.map(([d, fn]) => `${enHeure(d)}-${enHeure(fn)}`), problemes };
}

/** Contrat de l'assistant → contrat des réglages (JSON), les problèmes ajoutés à `problemes`. */
function contratEnReglage(c, problemes) {
  const depuis = c.depuis === null ? null : iso(c.depuis);
  if (c.offre === AUTRE) {
    if (!(c.prix >= 0) || c.prix > 5) problemes.push("Prix du kWh acheté : un nombre entre 0 et 5 € (ex. 0,20).");
    return { depuis, offre: AUTRE, prix: c.prix };
  }
  let heures_creuses = null;
  if (CATALOGUE.get(c.offre)?.suit_le_compteur) {
    const hiver = lireTableau(c.hiver), ete = c.saison ? lireTableau(c.ete) : null;
    problemes.push(...hiver.problemes, ...(ete?.problemes ?? []));
    if (!hiver.plages.length || (ete && !ete.plages.length)) problemes.push("Heures creuses : au moins une plage.");
    heures_creuses = { plages: hiver.plages, ...(ete ? { plages_ete: ete.plages } : {}) };
  }
  return { depuis, offre: c.offre, puissance_kva: c.puissance_kva, jour_choisi: c.jour_choisi, heures_creuses };
}

/** Les réglages saisis : {reglages, problemes}. */
export function reglagesSaisis(a) {
  const problemes = [];
  if (!a.compteurs.some((c) => roleDe(a, c) === "production")) problemes.push("Il faut au moins un compteur de production solaire.");
  if (!a.panneaux.length) problemes.push("Indiquez au moins la mise en service des panneaux.");
  if (!(a.panneaux[0]?.kwc > 0)) problemes.push("Panneaux : la puissance de la mise en service (Wc) doit être plus grande que zéro.");
  if (a.panneaux.some((e, i) => i > 0 && !(ajoutDe(a.panneaux, i) > 0))) problemes.push("Panneaux : chaque agrandissement a besoin d'une puissance ajoutée (Wc) plus grande que zéro.");
  if (a.panneaux.some((e) => !(e.cout >= 0))) problemes.push("Le coût des panneaux ne peut pas être négatif.");
  if (new Set(a.panneaux.map((e) => e.depuis)).size !== a.panneaux.length) problemes.push("Deux étapes des panneaux ont la même date.");
  const contrats = a.contrats.map((c) => contratEnReglage(c, problemes));
  if (new Set(a.contrats.map((c) => c.depuis)).size !== a.contrats.length) problemes.push("Contrat : deux lignes ont la même date.");
  if (a.vente.some((p) => !(p.prix >= 0) || p.prix > 5)) problemes.push("Prix du kWh vendu : un nombre entre 0 et 5 € (ex. 0,13).");
  if (new Set(a.vente.map((p) => p.depuis)).size !== a.vente.length) problemes.push("Prix du kWh vendu : deux lignes ont la même date.");
  for (const [id, b] of Object.entries(a.bornes)) {
    if (b.du !== null && b.au !== null && b.au < b.du) problemes.push(`${id} : la date de fin est avant la date de début.`);
  }
  if (problemes.length) return { reglages: null, problemes };
  const roles = {};
  for (const c of a.compteurs) roles[c.id] = roleDe(a, c);
  const brut = {
    panneaux: a.panneaux.map((e) => ({ depuis: iso(e.depuis), kwc: e.kwc, cout: e.cout })),
    contrats,
    prix_vente: a.vente.filter((p, i) => i > 0 || p.prix > 0 || a.vente.length > 1)
      .map((p) => ({ depuis: p.depuis === null ? null : iso(p.depuis), prix: p.prix })),
    roles, bornes: Object.fromEntries(Object.entries(a.bornes).filter(([id]) => a.compteurs.some((c) => c.id === id))
      .map(([id, b]) => [id, { du: b.du === null ? null : iso(b.du), au: b.au === null ? null : iso(b.au) }])),
  };
  try {
    return { reglages: lireReglages(brut), problemes };
  } catch (e) {
    return { reglages: null, problemes: [e.message] };
  }
}

// --- Écrans -------------------------------------------------------------------------------------------------

function etapes(n) {
  return `<p class="etapes">${NOMS_ETAPES.map((x, i) => (i + 1 === n ? `<b>${i + 1}. ${x}</b>` : `${i + 1}. ${x}`)).join(" → ")}</p>`;
}

function navigation(retour, suivant) {
  return `<div class="navigation">${retour ? bouton("Précédent", "a-etape", { valeur: retour, ico: "precedent" }) : ""}${suivant}</div>`;
}

const nombreChamp = (champ, valeur, { pas = "any", min = 0, libelle, unite = "" }) =>
  `<span class="nombre"><input type="number" inputmode="decimal" step="${pas}" min="${min}" value="${valeur ?? ""}" data-champ="${champ}" aria-label="${f.esc(libelle)}">${unite ? `<span>${unite}</span>` : ""}</span>`;

/** Ligne de compteur : nom, origine, période mesurée, rôle, dates d'utilisation facultatives. */
// --- Fichier venu d'ailleurs : le texte à donner à une IA ----------------------------------------------------

/** Le fichier prompts/texte-ia.txt : « version … » sur la première ligne, une ligne vide, puis le texte à copier.
 * {version, texte}, ou null s'il n'a pas cette forme. */
export function lirePrompt(brut) {
  const lignes = brut.replace(/\r\n/g, "\n").split("\n");
  if (!/^version \S/.test(lignes[0]) || lignes[1] !== "" || lignes.length < 3) return null;
  return { version: lignes[0].trim(), texte: lignes.slice(2).join("\n").trim() };
}

/** Le panneau « Mon fichier vient d'ailleurs ». prompt : null (pas encore chargé), {statut: "chargement" | "erreur"}
 * ou {statut: "ok", version, texte, copie: null | "ok" | "manuel"}. */
function panneauIa(prompt) {
  let bloc;
  if (!prompt || prompt.statut === "chargement") bloc = legende("Chargement du texte…");
  else if (prompt.statut === "erreur") {
    bloc = alerte("erreur", "Le texte n'a pas pu être chargé (page ouverte depuis un fichier, ou connexion coupée ?). Il est aussi dans le "
      + '<a href="https://github.com/hugz/Solarr/blob/main/prompts/texte-ia.txt" rel="noopener">code source de Solarr</a>, fichier prompts/texte-ia.txt (sans ses deux premières lignes).');
  } else {
    const etatCopie = prompt.copie === "ok" ? "Texte copié : collez-le dans l'IA." : prompt.copie === "manuel" ? "Le texte est sélectionné : appuyez sur Ctrl+C (ou ⌘+C sur Mac) pour le copier." : "";
    bloc = `<textarea class="texte-ia" readonly rows="14" spellcheck="false" data-prompt aria-label="Texte à donner à l'IA">${f.esc(prompt.texte)}</textarea>
      <div class="copie">${bouton(prompt.copie === "ok" ? "Copié" : "Copier le texte", "copier-prompt", { type: "primaire", ico: prompt.copie === "ok" ? "valider" : null })}
        <span class="copie-etat" role="status" aria-live="polite">${f.esc(etatCopie)}</span></div>
      <small class="version-ia">Texte : ${f.esc(prompt.version)}</small>`;
  }
  return depliant("Mes fichiers viennent d'ailleurs", `
    <p>Vos mesures viennent d'un onduleur, d'un autre compteur d'énergie, ou de plusieurs fichiers de formats différents ? Une IA capable d'exécuter du code peut les rassembler dans un fichier <b>solarr.csv</b> que Solarr sait lire. Les exports de Home Assistant et la courbe du Linky se déposent directement, sans cette étape.</p>
    <ol class="etapes-ia">
      <li>Copiez le texte ci-dessous.</li>
      <li>Ouvrez une IA capable d'exécuter du code (Claude, ChatGPT…), collez le texte et joignez vos fichiers (3 au plus).</li>
      <li>Vérifiez le résumé, téléchargez solarr.csv et déposez-le ici.</li>
    </ol>
    ${alerte("attention", "Avec cette méthode, <b>vos fichiers sont envoyés au service d'IA que vous choisissez</b>, selon ses conditions d'utilisation. Solarr, lui, n'envoie rien : il lit ensuite le fichier solarr.csv dans votre navigateur.")}
    ${bloc}`, { id: "ia", ico: "idee" });
}

function ligneCompteur(a, c, calendrier) {
  const e = etendue(c.serie);
  const periode = e ? `du ${f.date(jourLocal(e[0]))} au ${f.date(jourLocal(e[1] - 1))}` : "aucune mesure";
  const role = roleDe(a, c);
  // « Production solaire » n'est proposée qu'au compteur qui l'est déjà, ou s'il n'y en a pas encore (plusieurs
  // compteurs de production restent possibles en déposant leurs fichiers dans la zone Production solaire)
  const autreProduction = a.compteurs.some((x) => x.id !== c.id && roleDe(a, x) === "production");
  const options = (c.origine === "linky" ? ["reseau", "ignore"] : Object.keys(ROLES).filter((r) => r !== "production" || r === role || !autreProduction))
    .map((r) => `<option value="${r}"${r === role ? " selected" : ""}>${f.esc(ROLES[r])}</option>`).join("");
  const b = a.bornes[c.id] ?? { du: null, au: null };
  const min = e ? jourLocal(e[0]) : DATE_MIN, max = e ? jourLocal(e[1] - 1) : aujourdhui();
  const borne = (cle, texte) => (b[cle] === null
    ? bouton(texte, "a-borne", { valeur: `${c.id}~${cle}`, ico: "calendrier", classe: "petit" })
    : `<span class="borne">${champDate(`a-borne#${c.id}~${cle}`, cle === "du" ? "À partir du" : "Jusqu'au", b[cle], min, max, { ouvert: calendrier })}`
      + `${bouton("", "a-borne-sans", { valeur: `${c.id}~${cle}`, ico: "fermer", titre: "Sans limite", classe: "carre petit" })}</span>`);
  return `<div class="compteur">
    <div class="compteur-tete"><b>${f.esc(c.nom)}</b><span class="legende">${c.origine === "linky" ? "Linky" : c.origine === "solarr" ? "Solarr (IA)" : "Home Assistant"} · ${periode}</span>
      <button type="button" class="retirer" data-action="a-retirer-compteur" data-valeur="${f.esc(c.id)}" title="Supprimer ce fichier" aria-label="Supprimer ce fichier">${icone("effacer")}</button></div>
    <label class="champ"><span class="libelle"><span>Rôle</span></span><span class="select"><select data-champ="a-role" data-valeur="${f.esc(c.id)}">${options}</select>${icone("bas", "chevron")}</span></label>
    ${role === "ignore" ? "" : `<div class="bornes">${borne("du", "Utilisé à partir d'une date")}${borne("au", "Utilisé jusqu'à une date")}</div>`}
  </div>`;
}

/** Les trois fichiers, une étape chacun (1 à 3) : rôle, titre, précision, sources acceptées, où les trouver,
 * conséquence s'il manque (null : indispensable). */
export const ZONES = [
  { role: "production", titre: "Production solaire", precision: "indispensable", sources: ["Home Assistant", "Solarr"],
    ou: () => [`<b>Home Assistant</b> : ${FORMATS[0].aide}`], manque: null },
  { role: "injection", titre: "Injection dans le réseau (surplus)", precision: "facultatif : autoconsommation et économies",
    sources: ["Home Assistant", "Solarr"], ou: () => [`<b>Home Assistant</b> : ${FORMATS[0].aide}`],
    manque: "Sans <b>injection</b> (surplus envoyé au réseau), Solarr ne montre que la production et le rendement : ni autoconsommation, ni économies." },
  { role: "reseau", titre: "Consommation depuis le réseau (soutirage)", precision: "facultatif : consommation de la maison et autosuffisance",
    sources: ["Home Assistant", "EDF", "Enedis", "Solarr"],
    ou: () => [`<b>Home Assistant</b> (compteur général) : ${FORMATS[0].aide}`,
      "<b>EDF</b> (mesurée par le Linky) : <i>Ma consommation</i> → télécharger les données, puis prendre dans le zip le fichier <b>mes-puissances-atteintes-30min.csv</b>.",
      "<b>Enedis</b> (la même chose, quel que soit le fournisseur) : fichier <b>conso-courbe-30min_….csv</b>."],
    manque: "Sans <b>consommation depuis le réseau</b> (Linky ou compteur général), pas d'autosuffisance : la consommation de la maison reste inconnue." },
];
/** Étapes de l'assistant : les trois fichiers, puis les panneaux et les prix. */
const NOMS_ETAPES = ["Production", "Injection", "Consommation", "Panneaux", "Prix du kWh"];
export const ETAPE_PANNEAUX = 4, ETAPE_PRIX = 5;

const sourceHtml = (x) => (x === "Solarr" ? "<span>Solarr <small>(depuis une IA)</small></span>" : `<span>${x}</span>`);

/** Étape n (1 à 3) : le dépôt d'un des trois fichiers. */
function etapeFichier(a, calendrier, prompt, n) {
  const z = ZONES[n - 1];
  const ici = a.compteurs.filter((c) => roleDe(a, c) === z.role);
  const ignores = a.compteurs.filter((c) => roleDe(a, c) === "ignore");
  // Messages des fichiers déposés à cette étape seulement
  const lus = a.fichiers.filter((x) => x.zone === z.role).map((x) => (x.erreur ? alerte("erreur", f.esc(x.erreur))
    : alerte("succes", `<b>${f.esc(x.format === "Home Assistant" || x.format === NOM_FORMAT ? x.nom : "Courbe du Linky")}</b> (${f.esc(x.format === NOM_FORMAT ? "Solarr (IA)" : x.format)})${x.remplace ? ", données Solarr remplacées" : ""} : ${x.compteurs.map((id) => f.esc(a.compteurs.find((c) => c.id === id)?.nom ?? id)).join(", ")}`
      + (x.messages.length ? `<br><small>${x.messages.map(f.esc).join("<br>")}</small>` : "")))).join("");
  const manque = ici.length ? "" : z.manque ? alerte("info", z.manque)
    : a.compteurs.length ? alerte("attention", "Il manque la <b>production solaire</b> : c'est le seul fichier indispensable.") : "";
  const suivant = n === 1 ? bouton("Suivant", "a-etape", { type: "primaire", valeur: 2, ico: "suivant", inactif: !ici.length })
    : bouton(ici.length ? "Suivant" : "Passer cette étape", "a-etape", { type: "primaire", valeur: n + 1, ico: "suivant" });
  return `<section class="cadre"><h2>${z.titre} <small class="precision">${z.precision}</small></h2>
    <div class="sources" aria-label="Sources acceptées">${z.sources.map(sourceHtml).join("")}</div>
    <div class="zone-fichiers zone-${z.role}">
      ${ici.length ? `<div class="compteurs">${ici.map((c) => ligneCompteur(a, c, calendrier)).join("")}</div>` : ""}
      <label class="depot compact" data-depot="${z.role}">${icone("fichier")}<span><b>${ici.length ? "Ajouter un fichier" : "Choisir un fichier"}</b> ou le glisser ici</span>
        <input type="file" accept=".csv,text/csv" multiple data-champ="a-fichiers#${z.role}" aria-label="Fichier : ${z.titre}"></label>
    </div>
    ${ignores.length ? `<div class="zone-fichiers"><h3>Ignorés</h3><div class="compteurs">${ignores.map((c) => ligneCompteur(a, c, calendrier)).join("")}</div></div>` : ""}
    ${a.attente ? alerte("attention", `<b>Remplacer les données Solarr existantes ?</b> ${f.esc(a.attente.nom)} est un fichier Solarr, et des données Solarr sont déjà là. Remplacer : elles sont retirées et ce fichier prend leur place (rôles et dates choisis gardés). Annuler : rien ne change.<div class="boutons-confirmation">${bouton("Remplacer", "a-remplacer", { type: "primaire", valeur: "oui" })}${bouton("Annuler", "a-remplacer", { valeur: "non" })}</div>`) : ""}
    ${lus ? `<div class="messages-fichiers">${lus}</div>` : ""}
    ${manque}
    <h4>Où trouver ce fichier ?</h4>
    <ul class="formats">${z.ou().map((x) => `<li>${x}</li>`).join("")}</ul>
    ${legende(n === 1
      ? "Un fichier qui contient plusieurs compteurs (export Home Assistant, fichier Solarr) est réparti tout seul : les autres compteurs se retrouvent aux étapes Injection et Consommation, où vous pourrez vérifier leur rôle. Un nouvel export d'un compteur déjà déposé complète le précédent."
      : "Si votre export Home Assistant ou votre fichier Solarr contenait déjà ce compteur, il est déjà ici : vérifiez son rôle. Un nouvel export d'un compteur déjà déposé complète le précédent.")}
    ${n === 1 ? panneauIa(prompt) : ""}
    ${n === 1 ? legende(`${icone("cadenas")} Vos données ne quittent pas votre ordinateur : les fichiers sont lus et les calculs faits dans votre navigateur, rien n'est envoyé à un serveur. Seules les mesures heure par heure (sans n° de compteur ni nom) sont gardées, dans ce navigateur, pour la prochaine visite.`) : ""}
  </section>
  ${navigation(n === 1 ? null : n - 1, suivant)}`;
}

/** Puissance ajoutée par l'étape i (kWc) : les réglages gardent la puissance totale de chaque étape. */
export const ajoutDe = (panneaux, i) => (i === 0 ? panneaux[0].kwc : panneaux[i].kwc === null || panneaux[i - 1].kwc === null ? null : Math.round((panneaux[i].kwc - panneaux[i - 1].kwc) * 1e6) / 1e6);

/** Saisie de l'étape i (puissance de départ, ou ajoutée) : les étapes suivantes gardent leur ajout. */
export function changerPuissance(panneaux, i, kwc) {
  const ajouts = panneaux.map((_, k) => ajoutDe(panneaux, k));
  ajouts[i] = kwc;
  let total = 0;
  panneaux.forEach((e, k) => { total = ajouts[k] === null || total === null ? null : Math.round((total + ajouts[k]) * 1e6) / 1e6; e.kwc = total; });
}

function etapePanneaux(a, calendrier) {
  const debut = debutProduction(a);
  if (!a.panneaux.length) a.panneaux.push({ depuis: debut ?? aujourdhui(), kwc: null, cout: null });
  const lignes = a.panneaux.map((e, i) => `<div class="ligne">
      ${champDate(`a-pan-date#${i}`, i === 0 ? "Mise en service" : "Agrandissement le", e.depuis, DATE_MIN, aujourdhui(), { ouvert: calendrier })}
      <label class="champ"><span class="libelle"><span>${i === 0 ? "Puissance (Wc)" : `Puissance ajoutée${e.kwc > 0 ? ` (en tout ${f.wc(e.kwc)})` : ""}`}</span></span>${nombreChamp(`a-pan-kwc#${i}`, f.enW(ajoutDe(a.panneaux, i)), { pas: "1", libelle: i === 0 ? "Puissance en watts-crête" : "Puissance ajoutée en watts-crête", unite: "Wc" })}</label>
      <label class="champ"><span class="libelle"><span>${i === 0 ? "Coût d'installation (€)" : "Coût de l'ajout (€)"}</span></span>${nombreChamp(`a-pan-cout#${i}`, e.cout, { pas: "1", libelle: "Coût en euros", unite: "€" })}</label>
      ${i ? `<button type="button" class="retirer" data-action="a-retirer-ligne" data-valeur="panneaux:${i}" title="Retirer cette étape" aria-label="Retirer cette étape">${icone("fermer")}</button>` : "<span></span>"}
    </div>`).join("");
  const { problemes } = reglagesSaisis(a);
  const bloquants = problemes.filter((p) => /panneaux|Wc/.test(p));
  return `<section class="cadre"><h2>Votre production solaire</h2>
    ${debut !== null ? legende(`Production mesurée à partir du ${f.date(debut)}.`) : ""}
    <div class="tableau-etapes">${lignes}
      <button type="button" class="ajouter" data-action="a-ajouter" data-valeur="panneaux">${icone("suivant")}<span>Ajouter un agrandissement</span></button></div>
    ${bloquants.map((p) => alerte("erreur", f.esc(p))).join("")}
    ${a.panneaux.some((e) => e.kwc > KWC_PLAUSIBLE) ? alerte("attention", phraseWc(a.panneaux.find((e) => e.kwc > KWC_PLAUSIBLE).kwc)) : ""}
  </section>
  ${navigation(3, bouton("Suivant", "a-etape", { type: "primaire", valeur: ETAPE_PRIX, ico: "suivant", inactif: bloquants.length > 0 }))}`;
}

function tableauPrix(cle, liste, calendrier) {
  return liste.map((p, i) => `<div class="ligne">
      ${i === 0 ? '<div class="champ"><span class="libelle"><span>Depuis</span></span><span class="toujours">le début</span></div>'
        : champDate(`a-prix-date#${cle}:${i}`, "À partir du", p.depuis, DATE_MIN, aujourdhui(), { ouvert: calendrier })}
      <label class="champ"><span class="libelle"><span>Prix TTC</span></span>${nombreChamp(`a-prix#${cle}:${i}`, p.prix, { pas: "0.0001", libelle: "Prix en euros par kWh", unite: "€/kWh" })}</label>
      ${i ? `<button type="button" class="retirer" data-action="a-retirer-ligne" data-valeur="${cle}:${i}" title="Retirer ce prix" aria-label="Retirer ce prix">${icone("fermer")}</button>` : "<span></span>"}
    </div>`).join("")
    + `<button type="button" class="ajouter" data-action="a-ajouter" data-valeur="${cle}">${icone("suivant")}<span>Le prix a changé</span></button>`;
}

/** Plages d'heures creuses d'une saison (« hiver » : toute l'année sans saisons). */
function tableauPlages(i, saison, lignes, titre) {
  const heures = DEMI_HEURES.map((h) => [h, h.replace(":", " h ")]);
  const choix = (k, j, v) => liste(`a-c-plage#${i}:${saison}:${k}:${j}`, j ? "Fin" : "Début", heures, v, { cache: true });
  return `<div class="plages">${titre ? `<p>${titre}</p>` : ""}${lignes.map(([d, fn], k) => `<div class="plage">
      ${choix(k, 0, d)}<span>à</span>${choix(k, 1, fn)}
      ${lignes.length > 1 ? `<button type="button" class="retirer" data-action="a-c-plage-retirer" data-valeur="${i}:${saison}:${k}" title="Retirer cette plage" aria-label="Retirer cette plage">${icone("fermer")}</button>` : "<span></span>"}
    </div>`).join("")}
    <button type="button" class="ajouter" data-action="a-c-plage-ajouter" data-valeur="${i}:${saison}">${icone("suivant")}<span>Ajouter une plage</span></button></div>`;
}

/** Une ligne de contrat : date, offre, puissance (ou prix), puis heures creuses ou jour choisi selon l'offre. `dispo` :
 * {offre: [kVA…]} des grilles connues, null si on ne le sait pas encore. */
function ligneContrat(c, i, calendrier, dispo) {
  const offres = [...CATALOGUE.values()].map((o) => [o.code, `${o.nom_complet}${o.fermee ? ` (fermée ${o.fermee})` : ""}`]);
  offres.push([AUTRE, "Autre fournisseur (prix moyen)"]);
  const o = CATALOGUE.get(c.offre);
  const date = i === 0 ? '<div class="champ"><span class="libelle"><span>Depuis</span></span><span class="toujours">le début</span></div>'
    : champDate(`a-c-date#${i}`, "À partir du", c.depuis, DATE_MIN, aujourdhui(), { ouvert: calendrier });
  const troisieme = c.offre === AUTRE
    ? `<label class="champ"><span class="libelle"><span>Prix TTC</span></span>${nombreChamp(`a-c-prix#${i}`, c.prix, { pas: "0.0001", libelle: "Prix en euros par kWh", unite: "€/kWh" })}</label>`
    : liste(`a-c-kva#${i}`, "Puissance", PUISSANCES.map((k) => [k, `${k} kVA`]), c.puissance_kva);
  const retirer = i ? `<button type="button" class="retirer" data-action="a-retirer-ligne" data-valeur="contrats:${i}" title="Retirer ce contrat" aria-label="Retirer ce contrat">${icone("fermer")}</button>` : "<span></span>";
  let suite = "";
  if (o?.suit_le_compteur) {
    suite += `<div class="heures-creuses"><h4>Heures creuses de votre compteur</h4>
      ${legende("Sur la facture ou dans l'espace client (par exemple « HC 22h30 – 6h30 »). Plusieurs plages possibles.")}
      <div class="saisons">${tableauPlages(i, "hiver", c.hiver, c.saison ? "Hiver (1er novembre – 31 mars)" : null)}
      ${c.saison ? tableauPlages(i, "ete", c.ete, "Été (1er avril – 31 octobre)") : ""}</div>
      ${caseACocher(`a-c-saison#${i}`, "Plages différentes l'été", c.saison)}</div>`;
  }
  if (o?.calendrier?.nom === "week_end_plus") {
    suite += `<div class="jour-choisi">${liste(`a-c-jour#${i}`, "Jour choisi (prix réduit)", Object.entries(JOURS_CHOISIS), c.jour_choisi)}</div>`;
  }
  if (o && dispo && !(dispo[o.code] ?? []).includes(c.puissance_kva)) {
    suite += alerte("attention", `Pas de prix connus pour ${f.esc(o.nom)} à ${c.puissance_kva} kVA : cette offre n'existe peut-être pas à cette puissance.`);
  }
  if (o?.calendrier?.nom === "tempo" || o?.calendrier?.nom === "ejp") {
    suite += legende(`Les jours ${o.calendrier.nom === "tempo" ? "bleus, blancs et rouges" : "EJP"} réellement publiés sont utilisés, heure par heure.`);
  }
  return `<div class="contrat"><div class="ligne">${date}${liste(`a-c-offre#${i}`, "Offre", offres, c.offre)}${troisieme}${retirer}</div>${suite}</div>`;
}

function etapePrix(a, calendrier, dispo) {
  const { problemes } = reglagesSaisis(a);
  return `<section class="cadre"><h2>Prix du kWh</h2>
    <div><h4>Votre contrat d'électricité</h4>
    ${legende("Chaque kWh produit et consommé sur place est un kWh qu'on n'a pas acheté, au prix de votre contrat à cette heure-là (heures creuses, jour Tempo…), avec ses changements de prix. Si vous avez changé d'offre ou de puissance, ajoutez une ligne à la date du changement.")}
    <div class="tableau-etapes contrats">${a.contrats.map((c, i) => ligneContrat(c, i, calendrier, dispo)).join("")}
      <button type="button" class="ajouter" data-action="a-ajouter" data-valeur="contrats">${icone("suivant")}<span>Le contrat a changé</span></button></div></div>
    <div><h4>Le kWh vendu</h4>
    ${legende("Si le surplus injecté vous est payé (contrat de vente du surplus), son prix ; sinon 0.")}
    <div class="tableau-etapes prix">${tableauPrix("vente", a.vente, calendrier)}</div></div>
    ${problemes.map((p) => alerte("erreur", f.esc(p))).join("")}
  </section>
  ${navigation(ETAPE_PANNEAUX, bouton("Voir ma production", "a-terminer", { type: "primaire", ico: "valider", inactif: problemes.length > 0 }))}`;
}

/** L'assistant entier. `dispo` : grilles connues ({offre: [kVA…]}), null tant qu'on ne les connaît pas. */
export function vueAssistant(a, calendrier, prompt = null, dispo = null) {
  const contenu = a.etape <= ZONES.length ? etapeFichier(a, calendrier, prompt, a.etape) : a.etape === ETAPE_PANNEAUX ? etapePanneaux(a, calendrier) : etapePrix(a, calendrier, dispo);
  return `<div class="assistant">
    <header class="entete"><div class="marque"><img class="logo" src="assets/solarr.svg" alt="">
      <div><h1>Solarr</h1><p>Ce que produisent mes panneaux solaires, et ce qu'ils me rapportent</p></div></div></header>
    ${a.etape === 1 ? `<p class="accroche">Solarr, le simulateur de rentabilité et d'agrandissement de votre installation solaire.</p>` : ""}
    ${etapes(a.etape)}${contenu}</div>`;
}
