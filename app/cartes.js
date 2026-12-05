// Cartes en HTML de la synthèse : production et rendement, schéma animé des flux et jauges, économies,
// remboursement des panneaux.
//
// Convention d'affichage : Solarr ne montre que ce que les panneaux **rapportent** : un montant gagné est positif, en
// vert. Couleurs fixes partout : solaire (consommé sur place), solaire clair (injecté), gris (acheté au réseau).

import * as f from "./format.js";

const esc = f.esc;

export const SOLAIRE = "#f2a516";
export const INJECTION = "#f8d58a";
export const RESEAU = "#8c8c8c";
export const GAIN = "#2fb760";

/** « #ec4647 » → la même couleur, plus claire (mêlée de blanc). */
export function eclaircir(couleur, part = 0.55) {
  return "#" + [1, 3, 5].map((i) => Math.round(parseInt(couleur.slice(i, i + 2), 16) * part + 255 * (1 - part)).toString(16).padStart(2, "0")).join("");
}

// --- Petits graphiques en HTML ------------------------------------------------------------------------------

/** Une barre par mois, la valeur dessous puis le mois. mois : [{cle, libelle, valeur, texte, info}]. Quand la place
 * manque (ajusterMois, après affichage), le mois passe à son initiale, puis les valeurs s'écrivent en alternance. */
export function barresMois(mois, couleur) {
  if (!mois.length) return "";
  const max = Math.max(...mois.map((m) => m.valeur ?? 0)) || 1;
  const plusieursAnnees = new Set(mois.map((m) => m.cle.slice(0, 4))).size > 1;
  const colonnes = mois.map((m, i) => {
    const numero = Number(m.cle.slice(5, 7));
    const nom = f.MOIS[numero - 1];
    const taille = ((m.valeur ?? 0) / max) * 100;
    const barre = taille > 0.2 ? `<div class="en-barre" style="top:${(100 - taille).toFixed(2)}%;height:${taille.toFixed(2)}%;background:${couleur}"></div>` : "";
    const annee = plusieursAnnees && (i === 0 || numero === 1) ? `<span class="en-an">${m.cle.slice(0, 4)}</span>` : "";
    return `<div class="en-col" data-info="${esc(m.info)}"><div class="en-zone">${barre}<div class="en-zero" style="top:100%"></div></div>`
      + `<span class="en-val">${esc(m.texte)}</span>`
      + `<span class="en-nom"><span class="long">${nom}</span><span class="court">${nom[0].toUpperCase()}</span></span>${annee}</div>`;
  }).join("");
  const plusLong = Math.max(...mois.map((m) => m.texte.length));
  return `<div class="en-mois" data-mois="${mois.length}" data-long="${plusLong}">${colonnes}</div>`;
}

/** Après affichage : initiales des mois et valeurs alternées quand la carte est trop étroite. */
export function ajusterMois(racine) {
  for (const el of racine.querySelectorAll(".en-mois")) {
    const n = Number(el.dataset.mois);
    const largeur = el.clientWidth;
    el.classList.toggle("serre", largeur < n * 40 + (n - 1) * 3);
    el.classList.toggle("tres-serre", largeur < n * (6 * (Number(el.dataset.long) + 1) + 3) + (n - 1) * 3);
  }
}

/** Camembert à deux parts (dégradé conique), légende à côté. parts : [[nom, part de 0 à 1, couleur, détail (HTML)]]. */
export function camembert(parts, titre) {
  const p1 = Math.min(Math.max(parts[0][1], 0), 1);
  const legende = parts.map(([nom, x, c, detail]) => `<div><i style="background:${c}"></i><span><b>${f.pct(Math.min(Math.max(x, 0), 1), 0)}</b> `
    + `${esc(nom)}</span><small>${detail}</small></div>`).join("");
  return `<div class="en-camembert-corps"><div class="en-camembert" data-info="${esc(titre)}" `
    + `style="--p:${(p1 * 100).toFixed(1)}%;--c1:${parts[0][2]};--c2:${parts[1][2]}"></div><div class="en-parts">${legende}</div></div>`;
}

/** Jauge ronde : part de 0 à 1. */
export function jauge(nom, part, sens) {
  const p = Math.min(Math.max(part, 0), 1);
  return `<div class="en-jauge-ronde" data-info="${esc(`${nom} : ${f.pct(p)} ${sens}`)}" tabindex="0">`
    + `<div class="en-rond"><div class="en-anneau" style="--p:${(p * 100).toFixed(1)}%"></div><b>${f.pct(p)}</b></div>`
    + `<div class="en-jauge-nom">${esc(nom)}</div><div class="en-jauge-sens">${esc(sens)}</div></div>`;
}

// --- Schéma des flux ----------------------------------------------------------------------------------------

// Panneaux en haut, Réseau en bas à gauche, Maison en bas à droite (cercles de rayon 40).
const PANNEAUX = [170, 62], RES = [58, 200], MAISON = [282, 200], RAYON = 40;
const ICONES = {
  soleil: '<circle r="4.5"/>' + Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    return `<line x1="${(7 * Math.cos(a)).toFixed(1)}" y1="${(7 * Math.sin(a)).toFixed(1)}" x2="${(10 * Math.cos(a)).toFixed(1)}" y2="${(10 * Math.sin(a)).toFixed(1)}"/>`;
  }).join(""),
  pylone: '<path d="M-5 9 L0 -9 L5 9 M-6.5 -3.5 H6.5 M-4.6 2 H4.6 M-3 -3.5 L3.9 2 M3 -3.5 L-3.9 2"/>',
  maison: '<path d="M-8 0 L0 -8 L8 0 M-5.5 -2.5 V8 H5.5 V-2.5 M-1.8 8 V3 H1.8 V8"/>',
};

/** Arc d'un cercle à l'autre, légèrement bombé vers l'extérieur du triangle. */
function courbe([x1, y1], [x2, y2], bombe) {
  const l = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / l, uy = (y2 - y1) / l;
  const ax = x1 + RAYON * ux, ay = y1 + RAYON * uy, bx = x2 - RAYON * ux, by = y2 - RAYON * uy;
  const cx = (ax + bx) / 2 + bombe * uy, cy = (ay + by) / 2 - bombe * ux;
  return `M${ax.toFixed(1)} ${ay.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
}

/** D'où vient et où va l'électricité de la période : panneaux → maison, panneaux → réseau, réseau → maison. Les points
 * avancent d'autant plus vite que le flux est grand (le plus grand : un tour en 1,2 s). */
export function schemaFlux({ production, injection, autoconsommation, soutirage, consommation }) {
  const flux = [
    ["Panneaux → maison (autoconsommation)", autoconsommation, SOLAIRE, courbe(PANNEAUX, MAISON, 14)],
    ["Panneaux → réseau (injection)", injection, SOLAIRE, courbe(PANNEAUX, RES, -14)],
    ["Réseau → maison (achat)", soutirage, RESEAU, courbe(RES, MAISON, 0)],
  ];
  const plusGrand = Math.max(...flux.map((x) => x[1])) || 1;
  const kwh = (x) => f.kwh(x).replace(" ", " ");
  const traits = flux.map(([titre, v, couleur, chemin]) => {
    const points = v > 0.5 ? `<path class="points" d="${chemin}" stroke="${couleur}" style="animation-duration:${(1.2 + 4.8 * (1 - v / plusGrand)).toFixed(1)}s"/>` : "";
    return `<g data-info="${esc(`${titre} : ${kwh(v)}`)}"><path class="rail" d="${chemin}" stroke="${couleur}"/>${points}`
      + `<path d="${chemin}" stroke="transparent" stroke-width="14" fill="none"/></g>`;
  }).join("");
  const part = consommation ? autoconsommation / consommation : 0;
  const circonference = 2 * Math.PI * RAYON;
  const noeud = ([x, y], icone, couleur, nom, lignes, titre, anneau = "") => {
    const textes = lignes.map(([t, dy, classe]) => `<text x="${x}" y="${y + dy}" class="${classe}">${esc(t)}</text>`).join("");
    const bas = y > 100 ? y + RAYON + 18 : y - RAYON - 8;
    return `<g data-info="${esc(titre)}">${anneau || `<circle class="noeud" cx="${x}" cy="${y}" r="${RAYON}" stroke="${couleur}"/>`}`
      + `<g class="ico" stroke="${couleur}" transform="translate(${x} ${y - 15})">${ICONES[icone]}</g>`
      + `${textes}<text x="${x}" y="${bas}" class="nom">${esc(nom)}</text></g>`;
  };
  const [mx, my] = MAISON;
  const anneau = `<circle class="noeud" cx="${mx}" cy="${my}" r="${RAYON}" stroke="${RESEAU}"/>`
    + `<circle class="noeud" cx="${mx}" cy="${my}" r="${RAYON}" stroke="${SOLAIRE}" stroke-dasharray="${(circonference * part).toFixed(1)} ${circonference.toFixed(1)}" transform="rotate(-90 ${mx} ${my})"/>`;
  const noeuds = [
    noeud(PANNEAUX, "soleil", SOLAIRE, "Panneaux", [[kwh(production), 12, ""]], `Production solaire : ${kwh(production)}`),
    noeud(RES, "pylone", RESEAU, "Réseau", [[`→ ${kwh(soutirage)}`, 7, "petit"], [`← ${kwh(injection)}`, 22, "petit"]],
      `Acheté au réseau : ${kwh(soutirage)} · injecté : ${kwh(injection)}`),
    noeud(MAISON, "maison", SOLAIRE, "Maison", [[kwh(consommation), 12, ""]],
      `Consommation : ${kwh(consommation)}, dont ${f.pct(part, 0)} venue des panneaux`, anneau),
  ].join("");
  return `<svg class="en-flux" viewBox="0 0 340 266" role="img" aria-label="${esc(`Flux d'électricité de la période : panneaux ${kwh(production)}, achat au réseau ${kwh(soutirage)}, injection ${kwh(injection)}, consommation ${kwh(consommation)}`)}">${traits}${noeuds}</svg>`;
}

// --- Cartes -------------------------------------------------------------------------------------------------

export function carte(html, { classe = "", style = "" } = {}) {
  return `<div class="en-carte ${classe}"${style ? ` style="${style}"` : ""}>${html}</div>`;
}

export function secondaires(liste) {
  return `<div class="en-secondaires">${liste.map(([l, v, info]) => `<div${info ? ` data-info="${esc(info)}"` : ""}><span class="l">${esc(l)}</span><span class="v">${esc(v)}</span></div>`).join("")}</div>`;
}
