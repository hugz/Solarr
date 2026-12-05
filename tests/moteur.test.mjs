// Le moteur : lecture des exports, séries horaires, bilan, indicateurs, simulation, réglages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lireExportHa, ressembleAUnCompteur, roleDevine } from "../moteur/formats/ha.js";
import { lireFichier } from "../moteur/formats/index.js";
import { courbeVersSerie, etendue, fusionner, relevesVersSerie, valeur } from "../moteur/series.js";
import { construire } from "../moteur/bilan.js";
import { energie, investissement, parMois } from "../moteur/indicateurs.js";
import { simuler } from "../moteur/simulation.js";
import * as rg from "../moteur/reglages.js";
import { DEMI_HEURE, HEURE, deIso, instant, iso, jour, jourLocal, local, minuit } from "../moteur/temps.js";

const T = (texte) => Date.parse(texte);
const proche = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);

const REGLAGES = { panneaux: [{ depuis: "2026-06-01", kwc: 1, cout: 1000 }], prix_achat: [{ depuis: null, prix: 0.2 }], prix_vente: [], roles: {} };

test("export HA : colonnes reconnues, valeurs non numériques ignorées, relevés triés", () => {
  const r = lireExportHa("﻿entity_id,state,last_changed\nsensor.a,2.5,2026-06-01T10:00:00.000Z\nsensor.a,unavailable,2026-06-01T09:30:00.000Z\n"
    + "sensor.a,1.5,2026-06-01T09:00:00.000Z\nsensor.b,3,2026-06-01T09:00:00Z\n");
  assert.deepEqual(r.releves.get("sensor.a"), [[T("2026-06-01T09:00:00Z"), 1.5], [T("2026-06-01T10:00:00Z"), 2.5]]);
  assert.equal(r.ignorees.get("sensor.a"), 1);
  assert.equal(lireExportHa("a;b\n1;2"), null);
  assert.equal(ressembleAUnCompteur(Array.from({ length: 30 }, (_, i) => [i, i % 2 ? 100 : 2000])), false);
  assert.equal(ressembleAUnCompteur(Array.from({ length: 30 }, (_, i) => [i, i * 0.1])), true);
});

test("rôle deviné d'après le nom du compteur", () => {
  assert.equal(roleDevine("sensor.compteur_general_energie_returned"), "injection");
  assert.equal(roleDevine("sensor.panneau_solaire_energie"), "production");
  assert.equal(roleDevine("sensor.onduleur_energie"), "production");
  assert.equal(roleDevine("sensor.compteur_general_energie"), "reseau");
});

test("relevés HA → heures : ligne horaire = heure précédente, ligne minute = minute précédente, trou étalé", () => {
  const h = T("2026-06-01T08:00:00Z");
  const { serie } = relevesVersSerie([[h, 10], [h + HEURE, 10.5], [h + 2 * HEURE, 10.5], [h + 2 * HEURE + 5 * 60_000, 10.6]], { max: 2 });
  assert.equal(serie.h0, h);
  assert.deepEqual(serie.v.map((x) => Math.round(x * 1000) / 1000), [0.5, 0, 0.1]);
  // 4 kWh en 4 h sans relevé avec un maximum de 2 kWh/h : étalé sur les 4 heures
  const trou = relevesVersSerie([[h, 0], [h + 4 * HEURE, 4]], { max: 2 }).serie;
  assert.deepEqual(trou.v, [1, 1, 1, 1]);
  // bruit ignoré, remise à zéro signalée
  const r = relevesVersSerie([[h, 5], [h + HEURE, 4.99], [h + 2 * HEURE, 5.2], [h + 3 * HEURE, 0.3]], { max: 2, nom: "x" });
  proche(r.serie.v[1], 0.2);
  proche(r.serie.v[2], 0.3);
  assert.equal(r.anomalies.length, 1);
});

test("compteur immobile jusqu'à l'export : mesuré (zéro) jusque-là, 24 h au plus", () => {
  const h = T("2026-06-01T08:00:00Z");
  const { serie } = relevesVersSerie([[h, 1], [h + HEURE, 2]], { max: 2, finExport: h + 5 * HEURE });
  assert.deepEqual(serie.v, [1, 0, 0, 0, 0]);
  assert.equal(relevesVersSerie([[h, 1], [h + HEURE, 2]], { max: 2, finExport: h + 30 * HEURE }).serie.v.length, 1);
});

test("courbe du Linky → heures ; deux exports d'un compteur fusionnés (la plus grande valeur)", () => {
  const h = T("2026-06-01T08:00:00Z");
  const s = courbeVersSerie([[h + DEMI_HEURE, 1000], [h + HEURE, 2000], [h + 3 * HEURE, 500]]);
  assert.deepEqual(s.v, [1.5, null, 0.5]); // 3e heure : une demi-heure seulement, comptée double
  const f = fusionner({ h0: h, v: [1, 0.2] }, { h0: h + HEURE, v: [0.5, 2] });
  assert.deepEqual(f.v, [1, 0.5, 2]);
  assert.deepEqual(etendue({ h0: h, v: [null, 1, null] }), [h + HEURE, h + 2 * HEURE]);
  assert.equal(valeur(f, h - HEURE), null);
});

/** Compteurs factices du 1er au 10 juin 2026 (minuit à minuit, heure de Paris) : production 1 kWh/h de 10h à 16h (UTC), injection 0,25, achat 0,5
 * chaque heure. */
function compteurs({ sansInj = false, sansReseau = false } = {}) {
  const h0 = minuit(jour(2026, 6, 1)), n = 10 * 24;
  const serie = (fn) => ({ h0, v: Array.from({ length: n }, (_, i) => fn(new Date(h0 + i * HEURE).getUTCHours())) });
  const c = [{ id: "sensor.pv", nom: "sensor.pv", origine: "ha", role: "production", serie: serie((x) => (x >= 10 && x < 16 ? 1 : 0)) }];
  if (!sansInj) c.push({ id: "sensor.inj", nom: "sensor.inj", origine: "ha", role: "injection", serie: serie((x) => (x >= 10 && x < 16 ? 0.25 : 0)) });
  if (!sansReseau) c.push({ id: "linky", nom: "Linky", origine: "linky", role: "reseau", serie: serie(() => 0.5) });
  return c;
}

test("bilan : jours entiers communs, énergie, taux, économies", () => {
  const b = construire(compteurs(), rg.lire(REGLAGES));
  assert.deepEqual([iso(b.premier_jour), iso(b.dernier_jour)], ["2026-06-01", "2026-06-10"]); // compteurs pris à minuit, heure de Paris
  const e = energie(b, b.premier_jour, b.dernier_jour);
  assert.equal(e.couverture, 1);
  proche(e.production, 10 * 6);
  proche(e.autoconsommation, 10 * 6 * 0.75);
  proche(e.consommation, 10 * 24 * 0.5 + 10 * 4.5);
  proche(e.taux_autoconsommation, 0.75);
  proche(e.economies, 10 * 4.5 * 0.2);
  proche(e.production_specifique, 60);
  assert.deepEqual([...parMois(b, b.premier_jour, b.dernier_jour).keys()], ["2026-06"]);
});

test("bilan : sans injection, production seulement ; sans production, une erreur ; dates d'un compteur respectées", () => {
  const b = construire(compteurs({ sansInj: true }), rg.lire(REGLAGES));
  const e = energie(b, b.premier_jour, b.dernier_jour);
  assert.equal(e.economies, null);
  assert.equal(e.taux_autoconsommation, null);
  proche(e.production, 60);
  assert.ok(construire(compteurs().slice(1), rg.lire(REGLAGES)).erreur);
  const borne = construire(compteurs(), rg.lire({ ...REGLAGES, bornes: { "sensor.pv": { du: null, au: "2026-06-05" } } }));
  assert.equal(iso(borne.dernier_jour), "2026-06-05");
});

test("bilan : à chaque heure, le Linky d'abord, puis le compteur HA le plus récent", () => {
  const c = compteurs();
  const h0 = c[0].serie.h0;
  c.push({ id: "sensor.general", nom: "sensor.general", origine: "ha", role: "reseau", serie: { h0, v: c[0].serie.v.map(() => 9) } });
  c[2].serie = { h0, v: c[2].serie.v.map((x, i) => (i < 72 ? null : x)) }; // pas de Linky les 3 premiers jours
  const b = construire(c, rg.lire(REGLAGES));
  assert.equal(b.sout[0], 9);
  assert.equal(b.sout[b.n - 1], 0.5);
  assert.ok(b.avertissements.some((m) => m.includes("sans courbe du Linky")));
});

test("prix qui change, agrandissement : rendement et retour sur investissement", () => {
  const r = rg.lire({ panneaux: [{ depuis: "2026-06-01", kwc: 1, cout: 1000 }, { depuis: "2026-06-06", kwc: 2, cout: 500 }],
    prix_achat: [{ depuis: null, prix: 0.2 }, { depuis: "2026-06-06", prix: 0.3 }], prix_vente: [{ depuis: null, prix: 0.1 }], roles: {} });
  const b = construire(compteurs(), r);
  const e = energie(b, b.premier_jour, b.dernier_jour);
  proche(e.production_specifique, 5 * 6 + 5 * 3);
  proche(e.economies, 5 * 4.5 * 0.2 + 5 * 4.5 * 0.3 + 10 * 1.5 * 0.1);
  const inv = investissement(b);
  assert.equal(inv.investi, 1500);
  assert.equal(inv.annuelle, null); // moins d'un an
  assert.equal(inv.annees_restantes, null);
  proche(inv.economise, e.economies);
});

test("simulation : même puissance = même bilan ; plus de panneaux = plus d'autoconsommation, jamais plus que la consommation", () => {
  const b = construire(compteurs(), rg.lire(REGLAGES));
  const e = energie(b, b.premier_jour, b.dernier_jour);
  const meme = energie(simuler(b, 1), b.premier_jour, b.dernier_jour);
  for (const k of ["production", "autoconsommation", "injection", "soutirage"]) proche(meme[k], e[k]);
  const b3 = simuler(b, 3, 2000);
  const e3 = energie(b3, b.premier_jour, b.dernier_jour);
  proche(e3.production, 3 * e.production);
  proche(e3.consommation, e.consommation); // la maison consomme pareil
  proche(e3.autoconsommation, 10 * 6 * 1.25); // 0,75 consommé + 0,5 acheté avant : toute la consommation de ces heures
  proche(e3.production, e3.autoconsommation + e3.injection);
  assert.equal(investissement(b3).investi, 3000);
  assert.equal(simuler(construire(compteurs({ sansReseau: true }), rg.lire(REGLAGES)), 2), null);
});

test("réglages : aller-retour, erreurs", () => {
  const r = rg.lire({ ...REGLAGES, prix_vente: [{ depuis: null, prix: 0.04 }], roles: { "sensor.x": "ignore", "sensor.y": "inconnu" },
    bornes: { "sensor.pv": { du: "2026-06-02", au: null } } });
  assert.deepEqual(rg.lire(rg.ecrire(r)), r);
  assert.deepEqual(r.roles, { "sensor.x": "ignore" });
  assert.equal(r.bornes["sensor.pv"].du, deIso("2026-06-02"));
  assert.throws(() => rg.lire({ ...REGLAGES, panneaux: [] }));
  assert.throws(() => rg.lire({ ...REGLAGES, prix_achat: [] }));
  assert.equal(rg.kwcAu(r.panneaux, deIso("2026-05-31")), 0);
  // anciens réglages (un prix moyen) : un contrat « autre fournisseur »
  assert.deepEqual(r.contrats, [{ depuis: null, offre: "autre", puissance_kva: null, heures_creuses: null, jour_choisi: "mer", prix: 0.2 }]);
  const c = rg.lire({ ...REGLAGES, prix_achat: undefined, contrats: [
    { depuis: null, offre: "autre", prix: 0.19 },
    { depuis: "2026-06-05", offre: "hphc", puissance_kva: 9, heures_creuses: { plages: ["00:30-06:30", "13:00-15:00"], plages_ete: ["01:30-06:30", "11:30-14:30"] } },
    { depuis: "2026-08-01", offre: "zen_week_end_plus", puissance_kva: 6, jour_choisi: "ven", heures_creuses: null }] });
  assert.deepEqual(rg.lire(rg.ecrire(c)), c);
  assert.deepEqual(c.contrats[1].heures_creuses.plages, [[30, 390], [780, 900]]);
  assert.throws(() => rg.lire({ ...REGLAGES, contrats: [{ depuis: null, offre: "inconnue", puissance_kva: 6 }] }));
  assert.throws(() => rg.lire({ ...REGLAGES, contrats: [{ depuis: null, offre: "tempo", puissance_kva: 7 }] }));
});

/** Faux export EDF (en Latin-1) : un bloc par jour, heures de FIN de demi-heure décroissantes. */
function edfCsv(premier, n) {
  const lignes = ["", "Récapitulatif de mes puissances atteintes en W", "", "Date et heure de relève par le distributeur;Puissance atteinte (W);Nature de la donnée"];
  for (let k = 0; k < n; k++) {
    const [a, m, d] = iso(premier + k).split("-");
    lignes.push(`${d}/${m}/${a};;`);
    const fins = [];
    for (let t = instant(premier + k, 0) + DEMI_HEURE; t <= instant(premier + k + 1, 0); t += DEMI_HEURE) fins.push(local(t));
    for (const l of fins.reverse()) lignes.push(`${String(Math.floor(l.minute / 60)).padStart(2, "0")}:${String(l.minute % 60).padStart(2, "0")}:00;1000;Réelle`);
  }
  return new Uint8Array([...lignes.join("\n")].map((c) => c.charCodeAt(0) & 0xff));
}

test("fichiers : export HA, courbe du Linky EDF, refus d'un zip et d'un autre CSV", () => {
  const ha = lireFichier("history.csv", new TextEncoder().encode("entity_id,state,last_changed\nsensor.solaire,1,2026-06-01T08:00:00Z\nsensor.solaire,1.4,2026-06-01T09:00:00Z\n"));
  assert.equal(ha.format, "Home Assistant");
  assert.deepEqual(ha.compteurs.map((c) => [c.id, c.role]), [["sensor.solaire", "production"]]);
  const edf = lireFichier("mes-puissances-atteintes-30min.csv", edfCsv(jour(2026, 6, 1), 2));
  assert.equal(edf.format, "Espace client EDF");
  assert.equal(edf.compteurs[0].role, "reseau");
  assert.equal(edf.compteurs[0].serie.v.length, 48);
  assert.ok(edf.compteurs[0].serie.v.every((x) => x === 1));
  assert.equal(jourLocal(edf.compteurs[0].serie.h0), jour(2026, 6, 1));
  assert.match(lireFichier("export.zip", new Uint8Array([80, 75])).erreur, /zip/);
  assert.match(lireFichier("x.csv", new TextEncoder().encode("a;b\n1;2")).erreur, /ni un export/);
});

test("batterie : stocke le surplus, le rend le soir ; gain, pertes, limites de capacité et de puissance", async () => {
  const { simulerBatterie, bilanBatterie, batterieParDefaut, parCapacite } = await import("../moteur/batterie.js");
  const c0 = compteurs();
  const linky = c0[2].serie;
  linky.v = linky.v.map((x, i) => (c0[0].serie.v[i] > 0 ? 0 : x)); // rien acheté pendant que les panneaux produisent
  const b = construire(c0, rg.lire({ ...REGLAGES, prix_vente: [{ depuis: null, prix: 0.1 }] }));
  // chaque jour : 6 × 0,25 = 1,5 kWh de surplus ; 0,5 kWh acheté chaque heure hors production (18 h)
  const s = simulerBatterie(b, { capacite: 10, puissance_decharge: 5, rendement: 1 }, b.premier_jour, b.dernier_jour);
  proche(s.total.charge, 10 * 1.5);
  proche(s.total.decharge + s.reste, 10 * 1.5); // sans pertes, tout ce qui entre ressort (ou reste stocké)
  proche(s.apres.injection, 0);
  proche(s.total.gain, s.total.decharge * 0.2 - s.total.charge * 0.1);
  proche(s.apres.economies, s.avant.economies + s.total.gain);
  assert.ok(s.apres.taux_autoproduction > s.avant.taux_autoproduction);
  proche(s.apres.consommation, s.avant.consommation); // la maison consomme pareil
  // petite batterie : pleine chaque jour, le reste du surplus part sur le réseau
  const p = simulerBatterie(b, { capacite: 0.5, puissance_decharge: 5, rendement: 1 }, b.premier_jour, b.dernier_jour);
  assert.equal(p.total.joursPleins, 10);
  proche(p.apres.injection, 10 * 1);
  // charge limitée à 0,1 kW : 0,1 kWh par heure au plus
  const l = simulerBatterie(b, { capacite: 10, puissance_charge: 0.1, puissance_decharge: 5, rendement: 1 }, b.premier_jour, b.dernier_jour);
  proche(l.total.charge, 10 * 6 * 0.1);
  // décharge limitée à 0,8 kW (plug & play) : 0,5 kWh achetés par heure, toujours sous la limite ; à 0,2 kW, 0,2 kWh par heure
  const pp = simulerBatterie(b, { capacite: 10, puissance_decharge: 0.2, rendement: 1 }, b.premier_jour, b.dernier_jour);
  assert.ok(Math.max(...pp.decharge) <= 0.2 + 1e-12);
  proche(pp.total.charge, 10 * 1.5); // la charge, elle, n'est pas limitée
  // rendement 81 % : 90 % à la charge, 90 % à la décharge
  const r = simulerBatterie(b, { capacite: 10, puissance_decharge: 5, rendement: 0.81 }, b.premier_jour, b.dernier_jour);
  proche(r.total.decharge + r.reste * 0.9, r.total.charge * 0.81, 1e-6);
  assert.ok(r.apres.pertes > 0);
  const x = bilanBatterie(s, { capacite: 10, cout: 1000, duree: 10 }, 10);
  proche(x.gain_an, s.total.gain * 36.5);
  proche(x.remboursement, 1000 / x.gain_an);
  proche(x.bilan_vie, x.gain_an * 10 - 1000);
  const d = { ...batterieParDefaut(), capacite: 1.5, puissance_charge: null };
  assert.deepEqual([batterieParDefaut().capacite, batterieParDefaut().cout, batterieParDefaut().duree, batterieParDefaut().puissance_charge], [5, 1000, 15, 2.5]);
  assert.equal(d.puissance_decharge, 0.8);
  const c = parCapacite(b, { ...d, cout: 750 }, b.premier_jour, b.dernier_jour, [1, 1.5, 3]);
  assert.ok(c[0].gain_an < c[1].gain_an);
  proche(c[1].gain_an, c[2].gain_an); // au-delà du surplus du jour, une batterie plus grande ne rapporte rien de plus
  assert.equal(simulerBatterie(construire(compteurs({ sansReseau: true }), rg.lire(REGLAGES)), d, b.premier_jour, b.dernier_jour), null);
});

// --- Fichier solarr.csv (préparé par une IA) -----------------------------------------------------------------

const csv = (texte) => new TextEncoder().encode(texte);
const ENTETE_SOLARR = "date,production_kwh,soutirage_kwh,injection_kwh";

test("fichier solarr.csv : trois compteurs, cases vides inconnues, heure de Paris", () => {
  const r = lireFichier("solarr.csv", csv(`${ENTETE_SOLARR}\r\n2026-06-01T12:00,1.2345,0.0120,0.8000\r\n2026-06-01T13:00,,0.5,0\r\n2026-06-01T15:00,0.1,,\r\n`));
  assert.equal(r.format, "Fichier Solarr");
  assert.deepEqual(r.compteurs.map((c) => [c.id, c.role, c.origine]),
    [["solarr-production", "production", "solarr"], ["solarr-soutirage", "reseau", "solarr"], ["solarr-injection", "injection", "solarr"]]);
  const [p, s, i] = r.compteurs.map((c) => c.serie);
  assert.equal(p.h0, T("2026-06-01T10:00:00Z")); // 12:00 à Paris en été = 10:00 UTC
  assert.deepEqual(p.v, [1.2345, null, null, 0.1]); // 14:00 absente : inconnue
  assert.deepEqual(s.v, [0.012, 0.5, null, null]);
  assert.deepEqual(i.v, [0.8, 0, null, null]); // 0 écrit = 0 mesuré
  // une colonne entièrement vide ne donne pas de compteur
  assert.deepEqual(lireFichier("solarr.csv", csv(`${ENTETE_SOLARR}\n2026-06-01T12:00,1,,\n`)).compteurs.map((c) => c.id), ["solarr-production"]);
  assert.match(lireFichier("solarr.csv", csv(`${ENTETE_SOLARR}\n2026-06-01T12:00,,,\n`)).erreur, /sans aucune valeur/);
  // presque l'en-tête de Solarr : refusé avec une explication ; un tout autre en-tête : pas un fichier Solarr
  assert.match(lireFichier("solarr.csv", csv("date;production_kwh;soutirage_kwh;injection_kwh\n2026-06-01T12:00;1;;\n")).erreur, /ligne 1 : en-tête .* \(séparateur virgule\)/); // pas lu comme une courbe Enedis
  assert.match(lireFichier("x.csv", csv("date,prod\n2026-06-01T12:00,1\n")).erreur, /ni un fichier solarr\.csv/);
});

test("fichier solarr.csv : changements d'heure", () => {
  // mars : 02:00 n'existe pas, la ligne est ignorée avec un avertissement
  const mars = lireFichier("solarr.csv", csv(`${ENTETE_SOLARR}\n2026-03-29T01:00,1,,\n2026-03-29T02:00,5,,\n2026-03-29T03:00,2,,\n`));
  assert.deepEqual(mars.compteurs[0].serie.v, [1, 2]); // 01:00 (UTC+1) puis 03:00 (UTC+2) : une heure plus tard
  assert.equal(mars.compteurs[0].serie.h0, T("2026-03-29T00:00:00Z"));
  assert.match(mars.messages[0], /n'existe pas.*2026-03-29 02:00/);
  // octobre : une seule ligne 02:00 = les deux heures 02:00 additionnées, réparties moitié-moitié
  const oct = lireFichier("solarr.csv", csv(`${ENTETE_SOLARR}\n2026-10-25T01:00,,1,\n2026-10-25T02:00,,3,\n2026-10-25T03:00,,1,\n`));
  const s = oct.compteurs[0].serie;
  assert.equal(s.h0, T("2026-10-24T23:00:00Z"));
  assert.deepEqual(s.v, [1, 1.5, 1.5, 1]);
  assert.equal(s.v.reduce((x, y) => x + y), 5);
});

test("fichier solarr.csv : refusé, avec le numéro de ligne", () => {
  const erreur = (lignes) => lireFichier("solarr.csv", csv(`${ENTETE_SOLARR}\n${lignes}\n`)).erreur;
  assert.match(erreur("2026-06-01T12:00,-0.5,,"), /ligne 2 : valeur négative \(-0\.5\) dans production_kwh/);
  assert.match(erreur("2026-06-01T12:00,1,,\n2026-06-01T13:00,,abc,"), /ligne 3 : « abc » n'est pas un nombre \(soutirage_kwh\)/);
  assert.match(erreur("2026-06-01T12:00,1,,\n2026-06-01T12:00,2,,"), /ligne 3 : la date 2026-06-01T12:00 apparaît deux fois/);
  assert.match(erreur("2026-10-25T02:00,1,,\n2026-10-25T02:00,1,,"), /apparaît deux fois/);
  for (const d of ["01/06/2026 12:00", "2026-06-01T12:30", "2026-02-30T12:00", "2026-06-01T24:00", "2026-06-01 12:00"]) {
    assert.match(erreur(`${d},1,,`), /ligne 2 : date .* mal formée/, d);
  }
  assert.match(erreur("2026-06-01T12:00,1,"), /ligne 2 : 4 colonnes attendues/);
});

test("courbe Enedis : même achat au réseau lue directement et par un solarr.csv équivalent (W × 0,5 h, puis 2 demi-heures)", () => {
  // trois jours autour du passage à l'heure d'été (29/03/2026)
  const debut = instant(jour(2026, 3, 28), 0), fin = instant(jour(2026, 3, 31), 0);
  const puissance = (k) => 100 + ((k * 370) % 2900); // W, multiples de 10
  const heureLocale = (t) => { const l = local(t); return `${iso(l.jour)}T${String(Math.floor(l.minute / 60)).padStart(2, "0")}:${String(l.minute % 60).padStart(2, "0")}`; };
  const enedis = ["Courbe de charge Linky (pas 30 min) - PRM 00000000000000", "Horodate fin de pas;Puissance moyenne (W)"];
  const parHeure = new Map();
  for (let t = debut, k = 0; t < fin; t += DEMI_HEURE, k++) {
    enedis.push(`${heureLocale(t)}:00;${puissance(k)}`); // horodate = début de la demi-heure
    const h = t - (t % HEURE);
    parHeure.set(h, (parHeure.get(h) ?? 0) + (puissance(k) * 0.5) / 1000);
  }
  const solarr = [ENTETE_SOLARR, ...[...parHeure].map(([h, kwh]) => `${heureLocale(h)},,${kwh.toFixed(4)},`)];
  const direct = lireFichier("conso-courbe-30min_test.csv", csv(enedis.join("\n"))).compteurs[0].serie;
  const viaIa = lireFichier("solarr.csv", csv(solarr.join("\n"))).compteurs[0].serie;
  assert.equal(viaIa.h0, direct.h0);
  assert.equal(viaIa.v.length, direct.v.length);
  assert.equal(direct.v.length, 71); // 3 jours, dont un de 23 heures
  direct.v.forEach((x, i) => proche(viaIa.v[i], x, 1e-9));
  proche(viaIa.v.reduce((x, y) => x + y), direct.v.reduce((x, y) => x + y), 1e-9);
});

test("agrandissement avec batterie : mêmes indicateurs que la batterie, l'ajout rapporte au moins autant que sans", async () => {
  const { avecBatterie } = await import("../moteur/batterie.js");
  const b = construire(compteurs(), rg.lire(REGLAGES));
  const batt = { capacite: 2, puissance_charge: null, puissance_decharge: 0.8, rendement: 0.9 };
  const [d, f] = [b.premier_jour, b.dernier_jour];
  const avec1 = avecBatterie(b, batt, d, f);
  proche(avec1.economies, avec1.sim.apres.economies);
  proche(avec1.autoconsommation + avec1.soutirage, energie(b, d, f).consommation);
  const b2 = simuler(b, 3);
  const sans = energie(b2, d, f).economies - energie(b, d, f).economies;
  const avec = avecBatterie(b2, batt, d, f).economies - avec1.economies;
  assert.ok(avec >= sans - 1e-9, `${avec} < ${sans}`);
});

test("saut d'index impossible (premier index d'un compteur) : ignoré et signalé ; heure de production impossible mise de côté", () => {
  const t0 = Date.UTC(2025, 7, 2, 0);
  const releves = Array.from({ length: 400 }, (_, k) => [t0 + k * HEURE, 0.4 * k]); // 0,4 kWh par heure (assez de relevés pour estimer le débit)
  releves.splice(10, 0, [t0 + 9.5 * HEURE, 3.6]); // un relevé normal en cours d'heure
  const avecSaut = [[t0 - HEURE, 0], ...releves.map(([t, x]) => [t, x + 12.83])]; // 0 puis 12,83 : index de départ
  const { serie, anomalies } = relevesVersSerie(avecSaut, { nom: "pv" });
  assert.ok(Math.max(...serie.v) < 1, `max ${Math.max(...serie.v)}`);
  assert.ok(anomalies.some((m) => m.includes("ignoré")));
  // bilan : une heure de 12,83 kWh avec 1 kWc installé n'est pas de la production
  const c = compteurs();
  c[0].serie = { h0: c[0].serie.h0, v: c[0].serie.v.map((x, i) => (i === 30 ? 12.83 : x)) };
  const b = construire(c, rg.lire(REGLAGES));
  assert.ok(b.avertissements.some((m) => m.includes("dépasse ce que les panneaux")));
  assert.ok(energie(b, b.premier_jour, b.dernier_jour).pic[1] <= 1);
});
