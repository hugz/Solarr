// Solarr dans le navigateur : l'état de l'écran, l'affichage, les actions du visiteur. Tout est calculé ici, dans le
// navigateur : les fichiers déposés ne sont envoyés nulle part.

import { construire } from "../moteur/bilan.js";
import { AUTRE, puissancesDes } from "../moteur/prix.js";
import { energie } from "../moteur/indicateurs.js";
import { etendue } from "../moteur/series.js";
import { amj, deIso, jourLocal, jourSemaine } from "../moteur/temps.js";
import * as assistant from "./assistant.js";
import { deW } from "./format.js";
import * as donnees from "./donnees.js";
import { ongletBatterie } from "./batterie.js";
import { ajusterMois } from "./cartes.js";
import { alerte, bouton } from "./composants.js";
import { ongletJour } from "./jour.js";
import { ongletMensuel } from "./mensuel.js";
import { ongletReglages } from "./reglages.js";
import { coutPropose, ongletSimulation } from "./simulation.js";
import { kwcActuel } from "../moteur/simulation.js";
import * as stockage from "./stockage.js";
import { ongletSynthese } from "./synthese.js";
import * as tableau from "./tableau.js";

const app = document.getElementById("app");
// Présentation écrite dans index.html (lisible sans JavaScript) : montrée sous l'assistant seulement.
const presentation = document.getElementById("presentation");
presentation?.remove();
const PIED = '<footer class="pied"><a href="a-propos.html">À propos</a> · Vos données ne quittent pas votre ordinateur · '
  + '<a href="https://github.com/hugz/Solarr" rel="noopener">Code source</a> (licence MIT)</footer>';

const etat = {
  vue: "assistant", a: assistant.nouvelAssistant(), reglages: null, compteurs: [], b: null, refus: false,
  periode: { choix: "365", nbMois: 3, annee: null, du: null, au: null, ouverte: false },
  onglet: "synthese", semaine: null, jourChoisi: null, tri: {}, ouverts: {}, calendrier: null, sim: null, batt: null, battPanneaux: "actuels", simBatterie: "sans", jourUnite: "kWh", semainePeriode: null, prompt: null,
  tarifs: null, tarifsCle: null, dispo: null,
  graphiques: new Map(),
};

// --- Thème --------------------------------------------------------------------------------------------------

const clairDemande = matchMedia("(prefers-color-scheme: light)");

function appliquerTheme() {
  const t = stockage.theme();
  document.documentElement.dataset.theme = t === "appareil" ? (clairDemande.matches ? "clair" : "sombre") : t;
}
clairDemande.addEventListener("change", () => { appliquerTheme(); afficher(); });

// --- Affichage ----------------------------------------------------------------------------------------------

/** Grilles et calendriers des contrats EDF (téléchargés une fois) ; undefined pendant le chargement. */
function tarifs() {
  const kvas = puissancesDes(etat.reglages.contrats);
  if (!kvas.length) return null;
  const cle = kvas.join();
  if (etat.tarifsCle !== cle) {
    etat.tarifsCle = cle;
    etat.tarifs = null;
    Promise.all([donnees.communes(), donnees.grilles(kvas)]).then(([c, sources]) => {
      if (etat.tarifsCle !== cle) return;
      etat.tarifs = { sources, jours: c.jours, maj: c.maj };
      etat.b = null;
      afficher();
    });
  }
  return etat.tarifs ?? undefined;
}

function vueTableau() {
  const t = tarifs();
  if (t === undefined) return `<p class="chargement">Chargement des prix de l'électricité…</p>`;
  if (!etat.b) etat.b = construire(etat.compteurs, etat.reglages, t);
  const b = etat.b;
  if (b.erreur) return alerte("erreur", b.erreur) + bouton("Modifier les réglages ou les fichiers", "modifier", { type: "primaire", ico: "modifier" });
  const [debut, fin] = tableau.bornes(etat.periode, b);
  const e = energie(b, debut, fin);
  const graphique = (id, fn) => etat.graphiques.set(id, fn);
  const avecSimulation = b.avecInj && b.avecSout;
  if ((etat.onglet === "simulation" || etat.onglet === "batterie") && !avecSimulation) etat.onglet = "synthese";
  let contenu;
  if (etat.onglet === "mensuel") contenu = ongletMensuel(etat, b, debut, fin, graphique);
  else if (etat.onglet === "jour") contenu = ongletJour(etat, b, graphique, debut, fin);
  else if (etat.onglet === "simulation") contenu = ongletSimulation(etat, b, graphique);
  else if (etat.onglet === "batterie") contenu = ongletBatterie(etat, b, graphique);
  else if (etat.onglet === "reglages") contenu = ongletReglages(etat, b, etat.compteurs, stockage.theme());
  else contenu = ongletSynthese(b, debut, fin);
  return `${tableau.entete(etat, b, e, debut, fin)}${tableau.avertissements(b, e)}${tableau.barreOnglets(etat.onglet, avecSimulation)}
    <section class="vue" role="tabpanel">${contenu}</section>`;
}

function dessinerGraphiques() {
  for (const el of app.querySelectorAll("[data-graphique]")) {
    const fn = etat.graphiques.get(el.dataset.graphique);
    if (fn) el.innerHTML = fn(Math.max(280, el.clientWidth));
  }
  ajusterMois(app);
}

/** Sélecteur qui retrouve l'élément qui a le focus après un nouvel affichage (sinon le clavier perd sa place). */
function reperer(el) {
  if (!el || !app.contains(el)) return null;
  const v = (x) => CSS.escape(x);
  if (el.dataset.action) return `[data-action="${v(el.dataset.action)}"]` + (el.dataset.valeur !== undefined ? `[data-valeur="${v(el.dataset.valeur)}"]` : "");
  if (el.dataset.champ) return `[data-champ="${v(el.dataset.champ)}"]` + (el.type === "radio" || el.type === "checkbox" ? `[value="${v(el.value)}"]` : "")
    + (el.dataset.valeur !== undefined ? `[data-valeur="${v(el.dataset.valeur)}"]` : "");
  return null;
}

function afficher() {
  const focus = reperer(document.activeElement);
  etat.graphiques.clear();
  app.innerHTML = `<div class="vue">${etat.vue === "assistant" ? assistant.vueAssistant(etat.a, etat.calendrier, etat.prompt, etat.dispo) : vueTableau()}</div>${PIED}`;
  if (presentation && etat.vue === "assistant") app.querySelector(".pied").before(presentation);
  for (const det of app.querySelectorAll("details[data-depliant]")) {
    if (etat.ouverts[det.dataset.depliant]) det.open = true;
  }
  dessinerGraphiques();
  if (focus) app.querySelector(focus)?.focus({ preventScroll: true });
}

// --- Texte pour l'IA (étape Fichiers) ---------------------------------------------------------------------------

/** Charge prompts/texte-ia.txt à la première ouverture du panneau (et de nouveau après un échec). */
async function chargerPrompt() {
  if (etat.prompt && etat.prompt.statut !== "erreur") return;
  etat.prompt = { statut: "chargement" };
  afficher();
  try {
    const r = await fetch("prompts/texte-ia.txt", { cache: "no-cache" });
    const lu = r.ok ? assistant.lirePrompt(await r.text()) : null;
    etat.prompt = lu ? { statut: "ok", ...lu, copie: null } : { statut: "erreur" };
  } catch {
    etat.prompt = { statut: "erreur" };
  }
  afficher();
}

let minuteurCopie = null;

/** Copie le texte : presse-papiers (seulement en HTTPS ou sur localhost), sinon sélection + commande « copier » du
 * navigateur, sinon le texte reste sélectionné et l'écran dit d'appuyer sur Ctrl+C. */
async function copierPrompt() {
  const p = etat.prompt;
  if (p?.statut !== "ok") return;
  let ok = false;
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(p.texte);
      ok = true;
    } catch { /* repli ci-dessous */ }
  }
  const zone = () => app.querySelector("[data-prompt]");
  if (!ok && zone()) {
    zone().focus();
    zone().select();
    try { ok = document.execCommand("copy"); } catch { ok = false; }
  }
  p.copie = ok ? "ok" : "manuel";
  afficher();
  if (!ok) { zone()?.focus(); zone()?.select(); return; }
  clearTimeout(minuteurCopie);
  minuteurCopie = setTimeout(() => {
    if (etat.prompt?.copie !== "ok") return;
    etat.prompt.copie = null;
    afficher();
  }, 2000);
}

// --- Actions ------------------------------------------------------------------------------------------------

function haut() {
  window.scrollTo({ top: 0 });
}

async function deposer(fichiers, zone = null) {
  assistant.oublierErreurs(etat.a);
  for (const fichier of fichiers) assistant.ajouterFichier(etat.a, fichier.name, new Uint8Array(await fichier.arrayBuffer()), zone);
  afficher();
}

function terminer() {
  const { reglages } = assistant.reglagesSaisis(etat.a);
  if (!reglages) return;
  const compteurs = etat.a.compteurs;
  etat.refus = !stockage.ecrire(reglages, compteurs);
  Object.assign(etat, { reglages, compteurs, b: null, vue: "tableau", onglet: "synthese", a: assistant.nouvelAssistant(), semaine: null,
    jourChoisi: null, calendrier: null, sim: null, batt: null });
  etat.periode.ouverte = false;
  afficher();
  haut();
}

/** Jour par défaut d'une date facultative d'un compteur : le bord de ses mesures. */
function borneParDefaut(id, cle) {
  const c = etat.a.compteurs.find((x) => x.id === id);
  const e = c && etendue(c.serie);
  if (!e) return jourLocal(Date.now());
  return cle === "du" ? jourLocal(e[0]) : jourLocal(e[1] - 1);
}

const separer = (v) => { const k = v.lastIndexOf("~"); return [v.slice(0, k), v.slice(k + 1)]; };

const actions = {
  "copier-prompt": () => copierPrompt(),
  "a-remplacer": (v) => { assistant.repondreRemplacement(etat.a, v === "oui"); afficher(); },
  "j-unite": (v) => { etat.jourUnite = v; afficher(); },
  "s-batterie": (v) => { etat.simBatterie = v; afficher(); },
  "b-panneaux": (v) => { etat.battPanneaux = v; if (!etat.batt?.modifie) etat.batt = null; afficher(); }, // batterie proposée recalculée pour ces panneaux
  "a-etape": (v) => {
    etat.a.etape = Number(v);
    etat.calendrier = null;
    if (etat.a.etape === assistant.ETAPE_PRIX && !etat.dispo) donnees.disponibles().then((d) => { etat.dispo = d; afficher(); });
    afficher();
    haut();
  },
  "a-ajouter": (cle) => {
    const a = etat.a;
    const aujourdhui = jourLocal(Date.now());
    if (cle === "panneaux") {
      const der = a.panneaux.at(-1);
      a.panneaux.push({ depuis: Math.min(aujourdhui, (der?.depuis ?? aujourdhui) + 365), kwc: der?.kwc ?? null, cout: null }); // ajout à saisir
    } else if (cle === "contrats") {
      a.contrats.push(assistant.nouveauContrat(Math.max(aujourdhui, ...a.contrats.map((c) => (c.depuis ?? 0) + 1)), a.contrats.at(-1)));
    } else {
      const der = a[cle].at(-1);
      a[cle].push({ depuis: Math.max(aujourdhui, ...a[cle].map((p) => (p.depuis ?? 0) + 1)), prix: der.prix });
    }
    afficher();
  },
  "a-retirer-ligne": (v) => {
    const [cle, i] = v.split(":");
    if (cle === "panneaux") assistant.changerPuissance(etat.a.panneaux, Number(i), 0); // les étapes suivantes perdent cet ajout
    etat.a[cle].splice(Number(i), 1);
    afficher();
  },
  "a-c-plage-ajouter": (v) => { const [i, s] = v.split(":"); etat.a.contrats[Number(i)][s].push(["12:00", "14:00"]); afficher(); },
  "a-c-plage-retirer": (v) => { const [i, s, k] = v.split(":"); etat.a.contrats[Number(i)][s].splice(Number(k), 1); afficher(); },
  "a-retirer-compteur": (id) => { assistant.retirerCompteur(etat.a, id); afficher(); },
  "a-borne": (v) => {
    const [id, cle] = separer(v);
    const b = etat.a.bornes[id] ?? (etat.a.bornes[id] = { du: null, au: null });
    b[cle] = borneParDefaut(id, cle);
    afficher();
  },
  "a-borne-sans": (v) => {
    const [id, cle] = separer(v);
    const b = etat.a.bornes[id];
    if (b) {
      b[cle] = null;
      if (b.du === null && b.au === null) delete etat.a.bornes[id];
    }
    afficher();
  },
  "a-terminer": terminer,
  "corriger-wc": () => { // puissances mille fois trop grandes (saisies en W dans l'ancien champ en kWc) : divisées par 1 000
    const reglages = { ...etat.reglages, panneaux: etat.reglages.panneaux.map((e) => ({ ...e, kwc: e.kwc / 1000 })) };
    etat.refus = !stockage.ecrire(reglages, etat.compteurs);
    Object.assign(etat, { reglages, b: null, sim: null, batt: null });
    afficher();
  },
  onglet: (v) => { etat.onglet = v; etat.periode.ouverte = false; etat.calendrier = null; afficher(); },
  periode: () => { etat.periode.ouverte = !etat.periode.ouverte; etat.calendrier = null; afficher(); },
  modifier: () => { etat.a = assistant.nouvelAssistant(etat.reglages, etat.compteurs); etat.vue = "assistant"; etat.calendrier = null; afficher(); haut(); },
  effacer: () => {
    stockage.effacer();
    Object.assign(etat, { reglages: null, compteurs: [], b: null, vue: "assistant", a: assistant.nouvelAssistant(), refus: false, sim: null, batt: null });
    afficher();
    haut();
  },
  semaine: (v) => { etat.semaine = Math.max(etat.semaine - jourSemaine(etat.semaine) + Number(v), etat.b.premier_jour); afficher(); },
  jour: (v) => { etat.jourChoisi = v; afficher(); },
  "cal-ouvrir": (v) => {
    const k = v.lastIndexOf("|");
    const id = v.slice(0, k);
    const { a, m } = amj(deIso(v.slice(k + 1)));
    etat.calendrier = etat.calendrier?.id === id ? null : { id, a, m };
    afficher();
    app.querySelector(".calendrier .choisi, .calendrier .cal-grille button:not(:disabled)")?.focus({ preventScroll: true });
  },
  "cal-mois": (v) => {
    const c = etat.calendrier;
    const total = c.a * 12 + c.m - 1 + Number(v);
    etat.calendrier = { ...c, a: Math.floor(total / 12), m: (total % 12) + 1 };
    afficher();
  },
  "cal-jour": (v) => {
    const k = v.lastIndexOf("|");
    etat.calendrier = null;
    changer(v.slice(0, k), v.slice(k + 1), null);
  },
  trier: (v) => {
    const [id, k] = v.split(":");
    const t = etat.tri[id];
    etat.tri[id] = { colonne: Number(k), sens: t?.colonne === Number(k) ? -t.sens : 1 };
    afficher();
  },
};

const nombreOuNull = (v) => (v === "" || v === null ? null : Number(String(v).replace(",", ".")));

/** Champs : « nom » ou « nom#paramètre » (une ligne d'un tableau, un compteur). */
const champs = {
  "a-fichiers": (_, zone, el) => deposer([...el.files], zone),
  "a-role": (v, _, el) => { etat.a.roles[el.dataset.valeur] = v; afficher(); },
  "a-pan-date": (v, i) => { const n = deIso(v); if (n !== null) etat.a.panneaux[Number(i)].depuis = n; afficher(); },
  "a-pan-kwc": (v, i) => { assistant.changerPuissance(etat.a.panneaux, Number(i), deW(nombreOuNull(v))); afficher(); }, // saisi en Wc ; agrandissement : puissance ajoutée
  "a-pan-cout": (v, i) => { etat.a.panneaux[Number(i)].cout = nombreOuNull(v); afficher(); },
  "a-c-date": (v, i) => { const n = deIso(v); if (n !== null) etat.a.contrats[Number(i)].depuis = n; afficher(); },
  "a-c-offre": (v, i) => { const c = etat.a.contrats[Number(i)]; c.offre = v; if (v === AUTRE && c.prix === null) c.prix = assistant.PRIX_DEFAUT; afficher(); },
  "a-c-kva": (v, i) => { etat.a.contrats[Number(i)].puissance_kva = Number(v); afficher(); },
  "a-c-prix": (v, i) => { etat.a.contrats[Number(i)].prix = nombreOuNull(v); afficher(); },
  "a-c-jour": (v, i) => { etat.a.contrats[Number(i)].jour_choisi = v; afficher(); },
  "a-c-saison": (_, i, el) => { etat.a.contrats[Number(i)].saison = el.checked; afficher(); },
  "a-c-plage": (v, p) => { const [i, s, k, j] = p.split(":"); etat.a.contrats[Number(i)][s][Number(k)][Number(j)] = v; afficher(); },
  "a-prix-date": (v, p) => { const [cle, i] = p.split(":"); const n = deIso(v); if (n !== null) etat.a[cle][Number(i)].depuis = n; afficher(); },
  "a-prix": (v, p) => { const [cle, i] = p.split(":"); etat.a[cle][Number(i)].prix = nombreOuNull(v); afficher(); },
  "a-borne": (v, p) => {
    const [id, cle] = separer(p);
    const n = deIso(v);
    if (n !== null) (etat.a.bornes[id] ?? (etat.a.bornes[id] = { du: null, au: null }))[cle] = n;
    afficher();
  },
  "p-choix": (v) => { etat.periode.choix = v; afficher(); },
  "p-mois": (v) => { etat.periode.nbMois = Math.min(60, Math.max(1, Math.round(Number(v)) || 1)); afficher(); },
  "p-annee": (v) => { etat.periode.annee = Number(v); afficher(); },
  "p-du": (v) => { const n = deIso(v); if (n !== null) { etat.periode.du = n; afficher(); } },
  "p-au": (v) => { const n = deIso(v); if (n !== null) { etat.periode.au = n; afficher(); } },
  "cal-mois": (v) => { etat.calendrier = { ...etat.calendrier, m: Number(v) }; afficher(); },
  "cal-annee": (v) => { etat.calendrier = { ...etat.calendrier, a: Number(v) }; afficher(); },
  "j-date": (v) => { const n = deIso(v); if (n !== null) { etat.semaine = Math.max(n - jourSemaine(n), etat.b.premier_jour); afficher(); } },
  "s-ajout": (v) => { // saisie en Wc ; la puissance totale et, s'il n'a pas été saisi, le coût la suivent
    const x = deW(nombreOuNull(v));
    if (x > 0 && etat.b && etat.sim) {
      const kwc = Math.round((kwcActuel(etat.b) + x) * 1000) / 1000;
      etat.sim = { ...etat.sim, kwc, cout: etat.sim.coutModifie ? etat.sim.cout : coutPropose(etat.b, x) };
      if (!etat.batt?.modifie) etat.batt = null;
    }
    afficher();
  },
  "s-cout": (v) => { const x = nombreOuNull(v); if (x >= 0) etat.sim = { ...etat.sim, cout: x, coutModifie: true }; afficher(); },
  "b-capacite": (v) => { // le coût suit la capacité (même prix par kWh) tant qu'il n'a pas été saisi
    const x = nombreOuNull(v);
    if (x > 0) {
      const cout = etat.batt.coutModifie ? etat.batt.cout : Math.round((etat.batt.cout / etat.batt.capacite) * x / 10) * 10;
      etat.batt = { ...etat.batt, modifie: true, capacite: x, cout };
    }
    afficher();
  },
  "b-cout": (v) => { const x = nombreOuNull(v); if (x >= 0) etat.batt = { ...etat.batt, modifie: true, coutModifie: true, cout: x }; afficher(); },
  "b-charge": (v) => { const x = deW(nombreOuNull(v)); /* saisie en W */ if (x === null || x > 0) etat.batt = { ...etat.batt, modifie: true, puissance_charge: x }; afficher(); }, // vide = sans limite
  "b-decharge": (v) => { const x = deW(nombreOuNull(v)); /* saisie en W */ if (x > 0) etat.batt = { ...etat.batt, modifie: true, puissance_decharge: x }; afficher(); },
  "b-rendement": (v) => { const x = nombreOuNull(v); if (x >= 50 && x <= 100) etat.batt = { ...etat.batt, modifie: true, rendement: x / 100 }; afficher(); },
  "b-duree": (v) => { const x = nombreOuNull(v); if (x >= 1) etat.batt = { ...etat.batt, modifie: true, duree: Math.round(x) }; afficher(); },
  theme: (v) => { stockage.choisirTheme(v); appliquerTheme(); afficher(); },
};

function changer(champ, valeur, el) {
  const k = champ.indexOf("#");
  const nom = k < 0 ? champ : champ.slice(0, k), param = k < 0 ? null : champ.slice(k + 1);
  champs[nom]?.(valeur, param, el);
}

app.addEventListener("click", (e) => {
  const cible = e.target.closest("[data-action]");
  if (etat.calendrier && !e.target.closest(".champ-date")) { // clic hors du calendrier : il se ferme
    etat.calendrier = null;
    if (!cible) afficher();
  }
  if (!e.target.closest(".periode") && etat.periode.ouverte) { // clic ailleurs : la fenêtre de la période se ferme
    etat.periode.ouverte = false;
    if (!cible) afficher();
  }
  if (cible && !cible.disabled && actions[cible.dataset.action]) actions[cible.dataset.action](cible.dataset.valeur, cible);
});

document.addEventListener("keydown", (e) => {
  const cible = e.target.closest?.('[role="button"][data-action]');
  if (cible && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    actions[cible.dataset.action]?.(cible.dataset.valeur, cible);
  }
  if (e.key === "Escape" && (etat.calendrier || etat.periode.ouverte)) {
    etat.calendrier = null;
    etat.periode.ouverte = false;
    afficher();
  }
});

app.addEventListener("change", (e) => {
  const el = e.target.closest("[data-champ]");
  if (el) changer(el.dataset.champ, el.value, el);
});

app.addEventListener("toggle", (e) => {
  if (e.target.dataset?.depliant) etat.ouverts[e.target.dataset.depliant] = e.target.open;
  if (e.target.dataset?.depliant === "ia" && e.target.open) chargerPrompt();
}, true);

for (const type of ["dragenter", "dragover"]) {
  app.addEventListener(type, (e) => {
    const zone = e.target.closest("[data-depot]");
    if (zone) { e.preventDefault(); zone.classList.add("survol"); }
  });
}
app.addEventListener("dragleave", (e) => e.target.closest("[data-depot]")?.classList.remove("survol"));
app.addEventListener("drop", (e) => {
  const zone = e.target.closest("[data-depot]");
  if (zone) {
    e.preventDefault();
    deposer([...e.dataTransfer.files], zone.dataset.depot || null);
  }
});

// --- Bulle d'information (survol, toucher, clavier) ---------------------------------------------------------

const bulle = document.createElement("div");
bulle.id = "bulle";
bulle.setAttribute("role", "tooltip");
document.body.append(bulle);

function montrer(el, x, y) {
  bulle.textContent = el.getAttribute("data-info");
  bulle.classList.add("visible");
  const l = bulle.offsetWidth, h = bulle.offsetHeight;
  bulle.style.left = `${Math.min(Math.max(8, x + 14), innerWidth - l - 8)}px`;
  bulle.style.top = `${y + 18 + h > innerHeight ? y - h - 12 : y + 18}px`;
}
const cacher = () => bulle.classList.remove("visible");

document.addEventListener("pointermove", (e) => {
  const el = e.target.closest?.("[data-info]");
  if (el) montrer(el, e.clientX, e.clientY);
  else cacher();
});
document.addEventListener("focusin", (e) => {
  const el = e.target.closest?.("[data-info]");
  if (el) {
    const r = el.getBoundingClientRect();
    montrer(el, r.left, r.bottom - 10);
  }
});
document.addEventListener("focusout", cacher);
addEventListener("scroll", cacher, { passive: true });

let attente;
addEventListener("resize", () => {
  clearTimeout(attente);
  attente = setTimeout(dessinerGraphiques, 120);
});

// --- Démarrage ----------------------------------------------------------------------------------------------

appliquerTheme();
const garde = stockage.lire();
if (garde) {
  etat.reglages = garde.reglages;
  etat.compteurs = garde.compteurs;
  etat.vue = "tableau";
}
afficher();
