// Les données du visiteur restent chez lui, dans le stockage local de son navigateur, pour les retrouver à la visite
// suivante : ses réglages et les **séries horaires** tirées de ses fichiers (des heures et des kWh, sans le n° de PRM
// ni le nom qu'un fichier peut contenir ; quelques centaines de ko pour un an). Les fichiers eux-mêmes ne sont jamais
// gardés, et rien n'est envoyé à un serveur. Navigation privée ou stockage refusé : tout marche, mais il faudra
// redéposer les fichiers.

import { serieEnTexte } from "../moteur/series.js";
import * as rg from "../moteur/reglages.js";

const CLE = "solarr-donnees-v1";
const CLE_THEME = "solarr-theme";

/** {reglages, compteurs} gardés, ou null. */
export function lire() {
  try {
    const d = JSON.parse(localStorage.getItem(CLE));
    if (d && d.reglages && Array.isArray(d.compteurs)) {
      const compteurs = d.compteurs.filter((c) => c && c.id && c.serie && Array.isArray(c.serie.v))
        .map(({ id, nom, origine, role, serie }) => ({ id, nom, origine, role, serie: { h0: Number(serie.h0), v: serie.v } }));
      return { reglages: rg.lire(d.reglages), compteurs };
    }
  } catch {
    // stockage indisponible ou abîmé : comme s'il était vide
  }
  return null;
}

/** Garde réglages et compteurs ; false si le navigateur refuse (navigation privée, stockage plein). */
export function ecrire(reglages, compteurs) {
  try {
    localStorage.setItem(CLE, JSON.stringify({
      reglages: rg.ecrire(reglages),
      compteurs: compteurs.map(({ id, nom, origine, role, serie }) => ({ id, nom, origine, role, serie: serieEnTexte(serie) })),
    }));
    return true;
  } catch {
    return false;
  }
}

export function effacer() {
  try {
    localStorage.removeItem(CLE);
  } catch {
    // rien à effacer
  }
}

/** Thème choisi : « sombre » (par défaut), « clair » ou « appareil ». */
export function theme() {
  try {
    const t = localStorage.getItem(CLE_THEME);
    return ["sombre", "clair", "appareil"].includes(t) ? t : "sombre";
  } catch {
    return "sombre";
  }
}

export function choisirTheme(t) {
  try {
    localStorage.setItem(CLE_THEME, t);
  } catch {
    // le choix vaudra pour cette visite seulement
  }
}
