// Prix du kWh acheté heure par heure (contrats EDF, autre fournisseur), et contrôles de chaque offre du catalogue
// (offres/*.js) et de ses grilles (tarifs/ ou copie de test des grilles de la CRE, tests/donnees/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { construire } from "../moteur/bilan.js";
import { CATALOGUE } from "../moteur/catalogue.js";
import { energie } from "../moteur/indicateurs.js";
import { lirePlage, plagesAu, repartition, verifierDefinition } from "../moteur/offres.js";
import { calendriers } from "../moteur/prix.js";
import * as rg from "../moteur/reglages.js";
import { lireGrille, pourLaPuissance, puissances, verifierGrille } from "../moteur/tarifs.js";
import { HEURE, JOUR_MS, deIso, instant, jour, minuit } from "../moteur/temps.js";
import manuelles from "../tarifs/index.js";
import { jours, sources } from "./aide.mjs";

const proche = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const TARIFS = { sources, jours: jours() };

/** Du 1er au 10 juin 2026 : production 1 kWh/h de 12h à 18h (heure de Paris), injection 0,25, achat 0,5 chaque heure. */
function compteurs() {
  const h0 = minuit(jour(2026, 6, 1)), n = 10 * 24;
  const serie = (fn) => ({ h0, v: Array.from({ length: n }, (_, i) => fn(new Date(h0 + i * HEURE).getUTCHours())) });
  return [
    { id: "pv", nom: "pv", origine: "ha", role: "production", serie: serie((x) => (x >= 10 && x < 16 ? 1 : 0)) },
    { id: "inj", nom: "inj", origine: "ha", role: "injection", serie: serie((x) => (x >= 10 && x < 16 ? 0.25 : 0)) },
    { id: "linky", nom: "Linky", origine: "linky", role: "reseau", serie: serie(() => 0.5) },
  ];
}
const reglages = (contrats) => rg.lire({ panneaux: [{ depuis: "2026-06-01", kwc: 1, cout: 1000 }], contrats, prix_vente: [], roles: {} });
const kwh = (offre, kva, n) => lireGrille(pourLaPuissance(sources(offre, kva), kva)).periodes.find((p) => p.debut <= n && (p.fin === null || n <= p.fin)).kwh;
const indice = (b, n, heure) => (instant(n, heure * 60) - b.h0) / HEURE;

test("HP/HC : heures creuses du compteur, prix de la grille du jour ; prix moyen du kWh acheté", () => {
  const b = construire(compteurs(), reglages([{ depuis: null, offre: "hphc", puissance_kva: 6, heures_creuses: { plages: ["22:00-06:00", "12:00-14:00"] } }]), TARIFS);
  const p = kwh("hphc", 6, jour(2026, 6, 1));
  const e = energie(b, b.premier_jour, b.dernier_jour);
  proche(e.economies, 10 * (2 * 0.75 * p.hc + 4 * 0.75 * p.hp));
  proche(e.prix_moyen_achat, (10 * p.hc + 14 * p.hp) / 24);
  assert.deepEqual(b.avertissements, []);
});

test("HP/HC : heure à cheval (plage à la demi-heure) au prix moyen de ses deux demi-heures", () => {
  const b = construire(compteurs(), reglages([{ depuis: null, offre: "hphc", puissance_kva: 6, heures_creuses: { plages: ["22:30-06:30"] } }]), TARIFS);
  const n = jour(2026, 6, 3), p = kwh("hphc", 6, n);
  proche(b.achat[indice(b, n, 22)], (p.hp + p.hc) / 2);
  proche(b.achat[indice(b, n, 23)], p.hc);
  proche(b.achat[indice(b, n, 6)], (p.hp + p.hc) / 2);
});

test("Tempo : couleur publiée du jour, de 6h à 6h ; heures creuses 22h-6h", () => {
  const b = construire(compteurs(), reglages([{ depuis: null, offre: "tempo", puissance_kva: 6 }]), TARIFS);
  const n = jour(2026, 6, 3), p = kwh("tempo", 6, n);
  const couleur = TARIFS.jours.tempo.get(n);
  proche(b.achat[indice(b, n, 13)], p[`${couleur}_hp`]);
  proche(b.achat[indice(b, n, 23)], p[`${couleur}_hc`]);
  proche(b.achat[indice(b, n + 1, 3)], p[`${couleur}_hc`]); // la nuit appartient à la journée Tempo de la veille
});

test("contrat qui change, autre fournisseur, couleurs inconnues, grille absente : signalés", () => {
  const b = construire(compteurs(), reglages([{ depuis: null, offre: "autre", prix: 0.3 }, { depuis: "2026-06-06", offre: "base", puissance_kva: 6 }]), TARIFS);
  const base = kwh("base", 6, jour(2026, 6, 6)).base;
  proche(energie(b, b.premier_jour, b.dernier_jour).economies, 5 * 4.5 * 0.3 + 5 * 4.5 * base);
  const sansCouleurs = construire(compteurs(), reglages([{ depuis: null, offre: "tempo", puissance_kva: 6 }]), { sources, jours: {} });
  assert.ok(sansCouleurs.avertissements.some((m) => m.includes("aucun prix")));
  assert.equal(energie(sansCouleurs, sansCouleurs.premier_jour, sansCouleurs.dernier_jour).economies, 0);
  // quelques jours sans couleur : prix moyen du contrat pour ces heures-là
  const tempo = new Map(TARIFS.jours.tempo);
  tempo.delete(jour(2026, 6, 4));
  const trou = construire(compteurs(), reglages([{ depuis: null, offre: "tempo", puissance_kva: 6 }]), { sources, jours: { ...TARIFS.jours, tempo } });
  assert.ok(trou.avertissements.some((m) => m.includes("couleur Tempo inconnue") && m.includes("prix moyen")));
  assert.ok(trou.achat.every((x) => x > 0));
  const sansGrille = construire(compteurs(), reglages([{ depuis: null, offre: "hphc", puissance_kva: 36 }]), { sources: () => null, jours: {} });
  assert.ok(sansGrille.avertissements.some((m) => m.includes("HP/HC 36 kVA")));
});

test("Zen Week-End Plus : le jour choisi est au prix réduit", () => {
  const b = construire(compteurs(), reglages([{ depuis: null, offre: "zen_week_end_plus", puissance_kva: 6, jour_choisi: "mer" }]), TARIFS);
  const p = lireGrille(pourLaPuissance(manuelles.zen_week_end_plus, 6)).periodes[0].kwh;
  proche(b.achat[indice(b, deIso("2026-06-03"), 13)], p.reduit); // mercredi
  proche(b.achat[indice(b, deIso("2026-06-04"), 13)], p.semaine); // jeudi
});

// --- Catalogue -----------------------------------------------------------------------------------------------

const CALENDRIERS_CONNUS = Object.keys(calendriers());

function grilles(offre) {
  if (manuelles[offre]) return puissances(manuelles[offre]).map((k) => lireGrille(pourLaPuissance(manuelles[offre], k)));
  return [3, 6, 9, 12].map((k) => sources(offre, k)).filter(Boolean).map(lireGrille);
}

for (const [code, o] of CATALOGUE) {
  test(`${code} : définition cohérente, grilles sans trou, chaque heure de l'année a un cadran`, () => {
    assert.deepEqual(verifierDefinition(o), []);
    if (o.calendrier) assert.ok(CALENDRIERS_CONNUS.includes(o.calendrier.nom), "calendrier sans source (moteur/prix.js)");
    assert.equal(Boolean(o.cre), !manuelles[code], "une offre a soit un bloc `cre`, soit sa grille dans tarifs/index.js");
    const gs = grilles(code);
    assert.ok(gs.length, `aucune grille pour ${code}`);
    for (const g of gs) {
      assert.deepEqual(verifierGrille(g), []);
      for (const p of g.periodes) assert.deepEqual(Object.keys(p.kwh).sort(), [...o.cadrans].sort());
    }
    const hc = { plages: [lirePlage("22:30-06:30")], plages_ete: [lirePlage("02:00-07:00"), lirePlage("12:00-15:00")] };
    for (const valeur of o.calendrier ? o.calendrier.valeurs : [null]) {
      const cal = o.calendrier ? { [o.calendrier.nom]: { get: () => valeur } } : {};
      for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 7 * HEURE) {
        const parts = repartition(o, t, cal, plagesAu(hc, Math.floor(t / JOUR_MS)));
        assert.ok(parts && Math.abs(parts.reduce((s, [, x]) => s + x, 0) - 1) < 1e-9, `${new Date(t).toISOString()} ${valeur}`);
      }
    }
  });
}
