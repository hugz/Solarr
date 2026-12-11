// Le site : fichiers publiés, page, assistant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { ajoutDe, ajouterFichier, changerPuissance, lirePrompt, nouvelAssistant, reglagesSaisis, repondreRemplacement } from "../app/assistant.js";
import { ENTETE } from "../moteur/formats/solarr.js";
import { jour } from "../moteur/temps.js";

const ici = (chemin) => new URL(`../${chemin}`, import.meta.url);
const publies = ["app", "moteur", "offres", "tarifs", "css", "assets", "prompts"].flatMap((d) => readdirSync(ici(`${d}/`), { recursive: true }).map((f) => `${d}/${f}`));

test("noms des fichiers publiés : aucun mot visé par les bloqueurs de publicité (sinon le site ne s'affiche plus)", () => {
  const interdits = /analy|stat|track|kpi|conversion|metric|pixel|beacon|telemetr|\bads?\b|advert|banner|\bpub|promo|sponsor|affiliat|counter|tag(s|manager)?\b/i;
  assert.deepEqual(publies.filter((f) => interdits.test(f)), []);
});

test("la page précharge tous les modules, sans script en ligne", () => {
  const page = readFileSync(ici("index.html"), "utf-8");
  const modules = publies.filter((f) => f.endsWith(".js") && !["app/main.js", "app/theme.js"].includes(f));
  assert.deepEqual(modules.filter((m) => !page.includes(`href="${m}"`)), []);
  // Seule exception : la description JSON-LD pour les moteurs de recherche (des données, jamais exécutées).
  assert.ok(!/<script(?![^>]*\b(src=|type="application\/ld\+json"))[^>]*>/.test(page), "pas de script en ligne");
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(readFileSync(ici("a-propos.html"), "utf-8")));
});

test("assistant : il faut une production, une puissance, des prix valables", () => {
  const a = nouvelAssistant();
  assert.ok(reglagesSaisis(a).problemes.some((p) => p.includes("production")));
  a.compteurs.push({ id: "sensor.pv", nom: "sensor.pv", origine: "ha", role: "production", serie: { h0: 0, v: [1] } });
  a.panneaux.push({ depuis: jour(2026, 6, 1), kwc: null, cout: 100 });
  assert.ok(reglagesSaisis(a).problemes.some((p) => p.includes("(Wc)")));
  a.panneaux[0].kwc = 3;
  const { reglages, problemes } = reglagesSaisis(a);
  assert.deepEqual(problemes, []);
  assert.deepEqual(reglages.prix_vente, []); // 0 : surplus non payé
  assert.equal(reglages.roles["sensor.pv"], "production");
  assert.deepEqual(reglages.contrats.map((c) => [c.offre, c.puissance_kva]), [["base", 6]]);
  // HP/HC : heures creuses saisies, saisonnalisées ; plages qui se chevauchent refusées
  Object.assign(a.contrats[0], { offre: "hphc", saison: true, hiver: [["23:00", "07:00"]], ete: [["02:00", "07:00"], ["12:00", "15:00"]] });
  assert.deepEqual(reglagesSaisis(a).reglages.contrats[0].heures_creuses, { plages: [[1380, 420]], plages_ete: [[120, 420], [720, 900]] });
  a.contrats[0].ete.push(["14:00", "16:00"]);
  assert.ok(reglagesSaisis(a).problemes.some((p) => p.includes("chevauchent")));
  a.contrats[0].ete.pop();
  // autre fournisseur : un prix entre 0 et 5 €
  a.contrats.push({ ...a.contrats[0], depuis: jour(2026, 7, 1), offre: "autre", prix: -1 });
  assert.ok(reglagesSaisis(a).problemes.some((p) => p.includes("acheté")));
  a.contrats[1].prix = 0.21;
  assert.deepEqual(reglagesSaisis(a).reglages.contrats.map((c) => c.offre), ["hphc", "autre"]);
  // réglages gardés → assistant → mêmes réglages
  const r = reglagesSaisis(a).reglages;
  assert.deepEqual(reglagesSaisis({ ...nouvelAssistant(r, a.compteurs) }).reglages, r);
});

test("texte pour l'IA : une ligne de version, une ligne vide, puis le texte, qui demande l'en-tête lu par Solarr", () => {
  const brut = readFileSync(ici("prompts/texte-ia.txt"), "utf-8");
  assert.match(brut.split("\n")[0], /^version \d+ · \d{4}-\d{2}-\d{2}$/);
  const p = lirePrompt(brut);
  assert.ok(p, "forme du fichier : « version … », ligne vide, texte");
  assert.ok(!p.texte.startsWith("version"));
  assert.ok(p.texte.includes(ENTETE), `le texte doit demander l'en-tête exact ${ENTETE}`);
  assert.equal(lirePrompt("Je joins…"), null);
  // publié partout où le site l'est
  assert.ok(readFileSync(ici("outils/serveur.mjs"), "utf-8").includes('"prompts"'));
  assert.ok(readFileSync(ici("Dockerfile"), "utf-8").includes("COPY prompts/ prompts/"));
  assert.match(readFileSync(ici(".github/workflows/publication.yml"), "utf-8"), /cp -r .* prompts _site\//);
});

test("assistant : un nouveau solarr.csv remplace les données Solarr après confirmation, sinon rien ne change", () => {
  const fichier = (v) => new TextEncoder().encode(`${ENTETE}\n2026-06-01T12:00,${v},1,\n`);
  const a = nouvelAssistant();
  ajouterFichier(a, "solarr.csv", fichier(5));
  a.roles["solarr-production"] = "production";
  assert.equal(a.compteurs.length, 2);
  ajouterFichier(a, "solarr-corrige.csv", fichier(2)); // valeur plus basse : la fusion la perdrait
  assert.equal(a.attente.nom, "solarr-corrige.csv");
  repondreRemplacement(a, false);
  assert.equal(a.attente, null);
  assert.equal(a.compteurs.find((c) => c.id === "solarr-production").serie.v[0], 5);
  ajouterFichier(a, "solarr-corrige.csv", fichier(2));
  repondreRemplacement(a, true);
  assert.equal(a.compteurs.find((c) => c.id === "solarr-production").serie.v[0], 2);
  assert.equal(a.compteurs.length, 2);
  assert.equal(a.roles["solarr-production"], "production"); // rôles gardés
  assert.ok(a.fichiers.at(-1).remplace);
});

test("chaque dossier publié est servi par le serveur, copié dans l'image et publié sur GitHub Pages", () => {
  const serveur = readFileSync(ici("outils/serveur.mjs"), "utf-8");
  const image = readFileSync(ici("Dockerfile"), "utf-8");
  const copie = readFileSync(ici(".github/workflows/publication.yml"), "utf-8").match(/cp -r (.*) _site\//)[1].split(" ");
  for (const d of ["app", "moteur", "offres", "tarifs", "css", "assets", "prompts"]) {
    assert.ok(serveur.includes(`"${d}"`), `serveur : ${d}`);
    assert.ok(image.includes(`COPY ${d}/ ${d}/`), `Dockerfile : ${d}`);
    assert.ok(copie.includes(d), `publication : ${d}`);
  }
  assert.ok(image.includes("outils/maj-donnees.mjs"));
});

test("puissances saisies en W : affichées en Wc, gardées en kWc par le moteur", async () => {
  const f = await import("../app/format.js");
  assert.equal(f.enW(1), 1000);
  assert.equal(f.deW(1000), 1);
  assert.equal(f.wc(1), "1 000 Wc".replace(" ", " "));
  assert.equal(f.enW(null), null);
});

test("panneaux : un agrandissement se saisit en puissance ajoutée, les réglages gardent la puissance totale", () => {
  const p = [{ kwc: 1 }, { kwc: 1 }, { kwc: 2.5 }];
  changerPuissance(p, 1, 1); // 1 000 Wc ajoutés : l'étape suivante garde ses 1 500 Wc ajoutés
  assert.deepEqual(p.map((e) => e.kwc), [1, 2, 3.5]);
  assert.deepEqual(p.map((_, i) => ajoutDe(p, i)), [1, 1, 1.5]);
  changerPuissance(p, 0, 0.5);
  assert.deepEqual(p.map((e) => e.kwc), [0.5, 1.5, 3]);
  const a = nouvelAssistant();
  a.panneaux = [{ depuis: 1, kwc: 1, cout: 0 }, { depuis: 2, kwc: 1, cout: 0 }];
  assert.ok(reglagesSaisis(a).problemes.some((m) => m.includes("puissance ajoutée")));
});
