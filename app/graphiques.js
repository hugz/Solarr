// Graphiques en SVG, dessinés à la largeur réelle de leur place (app/main.js les redessine quand elle change).
// Couleurs fixes, identiques partout (app/cartes.js) : solaire consommé sur place, solaire clair injecté, gris acheté
// au réseau. Nombres à la française. Survol : attribut data-info (bulle d'information, app/main.js).

import { esc, nombre } from "./format.js";

const MARGE = { gauche: 58, droite: 8, haut: 10 };

/** Graduations « rondes » couvrant [min, max] : {bas, haut, pas, valeurs}. */
export function graduations(min, max, n = 5) {
  if (min === max) max = min + 1;
  const brut = (max - min) / n;
  let pas = 10 ** Math.floor(Math.log10(brut));
  const r = brut / pas;
  pas *= r >= 7.5 ? 10 : r >= 3.5 ? 5 : r >= 1.5 ? 2 : 1;
  const bas = Math.floor(min / pas + 1e-9) * pas;
  const haut = Math.ceil(max / pas - 1e-9) * pas;
  const valeurs = [];
  for (let v = bas; v <= haut + pas / 1000; v += pas) valeurs.push(Math.round(v / pas) * pas);
  return { bas, haut, pas, valeurs };
}

const decimalesDu = (pas) => (pas >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(pas))));

/** Rectangle aux coins arrondis du côté de sa valeur (en haut si positif, en bas si négatif). */
function barre(x, y, l, h, r, versLeHaut, attributs) {
  if (h <= 0.5 || l <= 0) return "";
  r = Math.min(r, l / 2, h);
  const d = versLeHaut
    ? `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + l - r}Q${x + l},${y} ${x + l},${y + r}V${y + h}Z`
    : `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + l - r}Q${x + l},${y + h} ${x + l},${y + h - r}V${y}Z`;
  return `<path d="${d}" ${attributs}/>`;
}

function axeY(g, y, largeur, titre, hauteurZone, { masquerNegatifs = false } = {}) {
  const dec = decimalesDu(g.pas);
  const lignes = g.valeurs.filter((v) => !(masquerNegatifs && v < 0)).map((v) => {
    const yy = y(v).toFixed(1);
    return `<line class="grille" x1="${MARGE.gauche}" x2="${largeur - MARGE.droite}" y1="${yy}" y2="${yy}"/>`
      + `<text x="${MARGE.gauche - 8}" y="${yy}" text-anchor="end" dominant-baseline="middle">${nombre(v, dec)}</text>`;
  }).join("");
  const milieu = MARGE.haut + hauteurZone / 2;
  return `<g class="axe">${lignes}<text transform="translate(12 ${milieu}) rotate(-90)" text-anchor="middle" font-size="12">${esc(titre)}</text></g>`;
}

function libellesX(categories, xCentre, y0) {
  return `<g class="axe">${categories.map((c, i) => c.lignes.map((l, k) => `<text x="${xCentre(i).toFixed(1)}" y="${y0 + 14 + k * 13}"`
    + ` text-anchor="middle">${esc(l)}</text>`).join("")).join("")}</g>`;
}

/** Barres groupées : une catégorie (mois) par groupe, une barre par série (offre).
 * categories : [{lignes: ["janv.", "2026"]}] ; series : [{nom, couleur, valeurs: [], infos: []}]. */
export function barresGroupees(largeur, { categories, series, titreY, hauteur = 320 }) {
  const lignesMax = Math.max(1, ...categories.map((c) => c.lignes.length));
  const zone = hauteur - MARGE.haut - 14 - lignesMax * 13;
  const max = Math.max(0, ...series.flatMap((s) => s.valeurs.filter((v) => v !== null)));
  const g = graduations(0, max || 1);
  const y = (v) => MARGE.haut + zone - (v / g.haut) * zone;
  const pas = (largeur - MARGE.gauche - MARGE.droite) / categories.length;
  const lg = (pas * 0.8) / series.length;
  const xCentre = (i) => MARGE.gauche + pas * (i + 0.5);
  let barres = "";
  categories.forEach((_, i) => series.forEach((s, k) => {
    const v = s.valeurs[i];
    if (v === null || v === undefined) return;
    const x = MARGE.gauche + pas * i + pas * 0.1 + k * lg;
    barres += barre(x + 0.5, y(v), lg - 1, y(0) - y(v), 4, true, `fill="${s.couleur}" data-info="${esc(s.infos[i])}"`);
  }));
  return `<svg class="graphique" width="${largeur}" height="${hauteur}" viewBox="0 0 ${largeur} ${hauteur}" role="img">`
    + `${axeY(g, y, largeur, titreY, zone)}${barres}${libellesX(categories, xCentre, MARGE.haut + zone)}</svg>`;
}

/** Barres simples, une couleur par barre (cadrans Tempo). */
export function barresSimples(largeur, { categories, valeurs, couleurs, infos, titreY, hauteur = 300 }) {
  const zone = hauteur - MARGE.haut - 28;
  const g = graduations(0, Math.max(0, ...valeurs) || 1);
  const y = (v) => MARGE.haut + zone - (v / g.haut) * zone;
  const pas = (largeur - MARGE.gauche - MARGE.droite) / categories.length;
  const xCentre = (i) => MARGE.gauche + pas * (i + 0.5);
  const barres = valeurs.map((v, i) => barre(xCentre(i) - pas * 0.38, y(v), pas * 0.76, y(0) - y(v), 4, true,
    `fill="${couleurs[i]}" data-info="${esc(infos[i])}"`)).join("");
  return `<svg class="graphique" width="${largeur}" height="${hauteur}" viewBox="0 0 ${largeur} ${hauteur}" role="img">`
    + `${axeY(g, y, largeur, titreY, zone)}${barres}${libellesX(categories, xCentre, MARGE.haut + zone)}</svg>`;
}

/** Barres empilées : une barre par catégorie, les séries de bas en haut ; au-dessus, `textes` (total…). Avec `action`,
 * chaque barre est cliquable (data-action, data-valeur = cle de la catégorie) et `choisi` est mise en avant.
 * categories : [{lignes: ["janv.", "2026"], cle}] ; series : [{couleur, valeurs: [], infos: []}]. `ligne` (facultatif) :
 * {valeurs, couleur, info} tracée par-dessus (une valeur par catégorie, null = rien). */
export function barresEmpilees(largeur, { categories, series, titreY, hauteur = 320, textes = null, action = null, choisi = null,
  ligne = null, finesse = 0.72 }) {
  const lignesMax = Math.max(1, ...categories.map((c) => c.lignes.length));
  const haut0 = MARGE.haut + (textes ? 16 : 0);
  const zone = hauteur - haut0 - 14 - lignesMax * 13;
  const totaux = categories.map((_, i) => series.reduce((s, x) => s + (x.valeurs[i] ?? 0), 0));
  const max = Math.max(0, ...totaux, ...(ligne ? ligne.valeurs.filter((v) => v !== null) : []));
  const g = graduations(0, max || 1);
  const y = (v) => haut0 + zone - (v / g.haut) * zone;
  const pas = (largeur - MARGE.gauche - MARGE.droite) / categories.length;
  const lb = Math.max(1, pas * finesse);
  const xCentre = (i) => MARGE.gauche + pas * (i + 0.5);
  let corps = "";
  categories.forEach((c, i) => {
    const x = xCentre(i) - lb / 2;
    let cumul = 0, rects = "";
    series.forEach((s) => {
      const v = s.valeurs[i];
      if (!v) return;
      const y1 = y(cumul + v), y0 = y(cumul);
      if (y0 - y1 > 0.2) rects += `<rect x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${lb.toFixed(1)}" height="${(y0 - y1).toFixed(1)}" fill="${s.couleur}" data-info="${esc(s.infos[i])}"/>`;
      cumul += v;
    });
    const estChoisi = action && c.cle === choisi;
    if (action) {
      corps += `<g class="cliquable" data-action="${action}" data-valeur="${esc(c.cle)}" opacity="${estChoisi || choisi === null ? 1 : 0.45}">`
        + `<rect x="${(xCentre(i) - pas / 2).toFixed(1)}" y="${haut0}" width="${pas.toFixed(1)}" height="${zone + 14 + lignesMax * 13}" fill="transparent"/>${rects}`
        + (estChoisi && cumul ? `<rect x="${x.toFixed(1)}" y="${y(cumul).toFixed(1)}" width="${lb.toFixed(1)}" height="${(y(0) - y(cumul)).toFixed(1)}" fill="none" stroke="currentColor" stroke-width="1.5" pointer-events="none"/>` : "")
        + "</g>";
    } else corps += rects;
    if (textes && textes[i]) {
      corps += `<text x="${xCentre(i).toFixed(1)}" y="${(y(cumul) - 6).toFixed(1)}" text-anchor="middle" font-size="12"${estChoisi ? ' font-weight="700"' : ""} pointer-events="none">${esc(textes[i])}</text>`;
    }
  });
  if (ligne) {
    const pts = ligne.valeurs.map((v, i) => (v === null ? null : [xCentre(i), y(v)]));
    let d = "";
    pts.forEach((p, i) => { if (p) d += `${i && pts[i - 1] ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`; });
    corps += `<path d="${d}" fill="none" stroke="${ligne.couleur}" stroke-width="2.5" stroke-linejoin="round" pointer-events="none"/>`
      + pts.map((p, i) => (p ? `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.5" fill="${ligne.couleur}" data-info="${esc(ligne.infos[i])}"/>` : "")).join("");
  }
  return `<svg class="graphique" width="${largeur}" height="${hauteur}" viewBox="0 0 ${largeur} ${hauteur}" role="img">`
    + `${axeY(g, y, largeur, titreY, zone + (textes ? 16 : 0))}${corps}${libellesX(categories, xCentre, haut0 + zone)}</svg>`;
}
