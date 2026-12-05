// Fichiers acceptés : exports de l'historique de Home Assistant (production, injection, consommation du réseau…),
// fichier `solarr.csv` (préparé par une IA à partir d'autres sources, voir prompts/texte-ia.txt) et courbe de 30 minutes
// du Linky (espace client EDF ou compte Enedis), qui donne l'électricité achetée au réseau.
// Chaque fichier devient une ou plusieurs séries horaires (moteur/series.js), seules gardées : le fichier lui-même
// ne l'est jamais (celui du Linky contient le n° de PRM, son nom aussi).
//
// Ajouter un format : un module ici qui rend des relevés (compteur cumulé) ou une courbe, puis une entrée dans
// `lireFichier` (et un test avec un petit exemple de fichier, sans donnée personnelle).

import { lireCourbe as lireEdf } from "./edf.js";
import { lireCourbe as lireEnedis } from "./enedis.js";
import { lireExportHa, ressembleAUnCompteur, roleDevine } from "./ha.js";
import { COLONNES, ErreurFichier, lireSolarr, NOM_FORMAT } from "./solarr.js";
import { courbeVersSerie, relevesVersSerie } from "../series.js";

export const ID_LINKY = "linky";

export const FORMATS = [
  { code: "ha", nom: "Home Assistant", aide: "<i>Historique</i> → choisir le compteur d'énergie (en kWh) et la période → "
    + "bouton de téléchargement. Un fichier par compteur ou plusieurs compteurs dans un même fichier." },
  { code: "edf", nom: "Espace client EDF", aide: "facultatif, pour l'électricité achetée : <i>Ma consommation</i> → "
    + "télécharger les données, puis prendre dans le zip le fichier <b>mes-puissances-atteintes-30min.csv</b>." },
  { code: "enedis", nom: "Compte Enedis", aide: "facultatif, à la place du précédent : fichier <b>conso-courbe-30min_….csv</b>." },
];

/** Les exports EDF sont en Latin-1 ; un fichier réenregistré peut être en UTF-8. */
export function decoder(octets) {
  try {
    const texte = new TextDecoder("utf-8", { fatal: true }).decode(octets);
    return texte.charCodeAt(0) === 0xfeff ? texte.slice(1) : texte;
  } catch {
    return new TextDecoder("latin1").decode(octets);
  }
}

/** Ce qu'un fichier contient : {compteurs: [{id, nom, origine, role, serie}], messages: [], format} ; ou {erreur}. */
export function lireFichier(nomFichier, octets) {
  if (!nomFichier.toLowerCase().endsWith(".csv")) return { erreur: `${nomFichier} : il faut un fichier CSV (pas un zip).` };
  const texte = decoder(octets);
  const ha = lireExportHa(texte);
  if (ha) {
    const compteurs = [], messages = [];
    // moment de l'export ≈ dernier relevé, tous compteurs du fichier confondus
    const finExport = Math.max(...[...ha.releves.values()].map((r) => r.at(-1)[0]));
    for (const [entite, releves] of ha.releves) {
      if (!ressembleAUnCompteur(releves)) {
        messages.push(`${entite} ne ressemble pas à un compteur d'énergie en kWh (une puissance en W ?) : ignoré.`);
        continue;
      }
      const { serie, anomalies } = relevesVersSerie(releves, { nom: entite, finExport });
      messages.push(...anomalies);
      if (serie) compteurs.push({ id: entite, nom: entite, origine: "ha", role: roleDevine(entite), serie });
    }
    for (const [entite, n] of ha.ignorees) messages.push(`${entite} : ${n} valeur(s) non numérique(s) ignorée(s).`);
    if (!compteurs.length) return { erreur: `${nomFichier} : aucun compteur d'énergie utilisable.${messages.length ? " " + messages.join(" ") : ""}` };
    return { format: "Home Assistant", compteurs, messages };
  }
  let solarr;
  try {
    solarr = lireSolarr(texte);
  } catch (e) {
    if (e instanceof ErreurFichier) return { erreur: `${nomFichier} : ${e.message}` };
    throw e;
  }
  if (solarr) {
    const compteurs = COLONNES.flatMap(([role, id, nom], i) => (solarr.series[i] ? [{ id, nom, origine: "solarr", role, serie: solarr.series[i] }] : []));
    if (!compteurs.length) return { erreur: `${nomFichier} : fichier Solarr sans aucune valeur.` };
    return { format: NOM_FORMAT, compteurs, messages: solarr.messages };
  }
  for (const [lire, nom] of [[(t) => lireEdf(t).points, "Espace client EDF"], [lireEnedis, "Compte Enedis"]]) {
    let points;
    try {
      points = lire(texte);
    } catch {
      continue;
    }
    if (points.length) {
      return { format: nom, messages: [], compteurs: [{ id: ID_LINKY, nom: "Linky", origine: "linky", role: "reseau", serie: courbeVersSerie(points) }] };
    }
  }
  return { erreur: `${nomFichier} : ni un export de l'historique de Home Assistant, ni un fichier solarr.csv, ni une courbe de 30 minutes du Linky.` };
}
