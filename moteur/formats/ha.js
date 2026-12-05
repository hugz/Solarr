// Lecture d'un export de l'historique de Home Assistant (CSV « entity_id,state,last_changed », heures en UTC) : les
// relevés de chaque compteur d'énergie (index cumulé en kWh).
//
// Particularités de l'export (vérifiées sur un an et demi d'historique) :
// * HA n'écrit une ligne que quand la valeur change : une ligne absente n'est pas un trou, le compteur n'a pas bougé ;
// * au-delà de dix jours (purge par défaut), il ne reste que les statistiques long terme : une ligne par heure, à
//   l'heure pile ; avant, une ligne à chaque changement (environ une par minute) ;
// * des valeurs non numériques (« unavailable », « unknown ») quand le capteur ne répond pas : ignorées.

const COLONNES = ["entity_id", "state", "last_changed"];

/** Découpe une ligne CSV (guillemets acceptés, mais HA n'en met pas). */
function champs(ligne) {
  if (!ligne.includes('"')) return ligne.split(",");
  const r = [];
  let courant = "", entre = false;
  for (let i = 0; i < ligne.length; i++) {
    const c = ligne[i];
    if (c === '"') {
      if (entre && ligne[i + 1] === '"') { courant += '"'; i++; } else entre = !entre;
    } else if (c === "," && !entre) { r.push(courant); courant = ""; } else courant += c;
  }
  r.push(courant);
  return r;
}

/** {releves: Map(entité → [[instant UTC (ms), kWh], …] triés), ignorees: Map(entité → nombre)} ; null si le texte
 * n'est pas un export de l'historique de HA. */
export function lireExportHa(texte) {
  const lignes = texte.replace(/^﻿/, "").split(/\r?\n/);
  const tete = champs(lignes[0] ?? "").map((x) => x.trim());
  const k = COLONNES.map((c) => tete.indexOf(c));
  if (k.some((x) => x < 0)) return null;
  const releves = new Map(), ignorees = new Map();
  for (let i = 1; i < lignes.length; i++) {
    if (!lignes[i].trim()) continue;
    const c = champs(lignes[i]);
    const entite = c[k[0]]?.trim(), etat = c[k[1]]?.trim(), quand = c[k[2]]?.trim();
    if (!entite || !quand) continue;
    const v = Number(etat);
    const t = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(quand) ? quand : `${quand}Z`);
    if (etat === "" || !Number.isFinite(v) || !Number.isFinite(t)) {
      ignorees.set(entite, (ignorees.get(entite) ?? 0) + 1);
      continue;
    }
    if (!releves.has(entite)) releves.set(entite, []);
    releves.get(entite).push([t, v]);
  }
  for (const r of releves.values()) r.sort((a, b) => a[0] - b[0]);
  return { releves, ignorees };
}

/** Un compteur d'énergie (kWh) ne fait que monter ; une puissance (W) monte et descend sans cesse. Sert à refuser
 * l'export d'une puissance pris par erreur à la place d'un compteur. */
export function ressembleAUnCompteur(releves) {
  if (releves.length < 10) return true;
  let baisses = 0;
  for (let i = 1; i < releves.length; i++) if (releves[i][1] < releves[i - 1][1] - 0.05) baisses++;
  return baisses / (releves.length - 1) < 0.05;
}

/** Rôle deviné d'après le nom de l'entité (l'utilisateur peut le changer) : injection, production ou réseau. */
export function roleDevine(entite) {
  const n = entite.toLowerCase();
  if (/return|inject|export|restitu|surplus|feed|revente|vendu/.test(n)) return "injection";
  if (/sol[ae]i?r|\bpv\b|_pv|pv_|panneau|panel|photovolt|production|produit|onduleur|inverter|micro_?ond|apsystem|enphase|hoymiles/.test(n)) return "production";
  return "reseau";
}
