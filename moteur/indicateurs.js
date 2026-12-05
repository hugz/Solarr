// Indicateurs d'une période (jours de Paris, bornes incluses) : énergie, taux, rendement, économies ; et le retour sur
// investissement. Seules les heures complètes comptent (moteur/bilan.js).
//
// Vocabulaire :
// * autoconsommation (taux) = part de la production consommée sur place ;
// * autoproduction (ou autosuffisance) = part de la consommation couverte par les panneaux ;
// * rendement = production par kWc installé (kWh/kWc), la puissance installée de chaque jour ;
// * économies = autoconsommation × prix du kWh acheté à cette heure-là (ce qu'on n'a pas acheté, selon le contrat :
//   moteur/prix.js) + injection × prix du kWh vendu.

import { indices } from "./bilan.js";
import { investiAu, kwcAu, prixAu } from "./reglages.js";
import { cleMois, HEURE } from "./temps.js";

const ratio = (a, b) => (b ? a / b : null);

export class Cumul {
  constructor(b) {
    this.b = b;
    this.production = 0; this.production_specifique = 0; this.injection = 0; this.autoconsommation = 0;
    this.soutirage = 0; this.economies_achat = 0; this.economies_vente = 0; this.depense_achat = 0;
    this.heures_totales = 0; this.heures_completes = 0; this.pic = null;
  }

  ajouter(i, kwc, vente) {
    const b = this.b;
    this.heures_totales++;
    if (!b.complet[i]) return;
    this.heures_completes++;
    const p = b.prod[i];
    this.production += p;
    if (kwc) this.production_specifique += p / kwc;
    if (this.pic === null || p > this.pic[1]) this.pic = [b.h0 + i * HEURE, p];
    if (b.avecInj) {
      const auto = Math.max(0, p - b.inj[i]);
      this.injection += b.inj[i];
      this.autoconsommation += auto;
      this.economies_achat += auto * b.achat[i];
      this.economies_vente += b.inj[i] * vente;
    }
    if (b.avecSout) {
      this.soutirage += b.sout[i];
      this.depense_achat += b.sout[i] * b.achat[i];
    }
  }

  get consommation() { return this.b.avecInj && this.b.avecSout ? this.soutirage + this.autoconsommation : null; }
  get economies() { return this.b.avecInj ? this.economies_achat + this.economies_vente : null; }
  get taux_autoconsommation() { return this.b.avecInj ? ratio(this.autoconsommation, this.production) : null; }
  get taux_autoproduction() { return this.consommation === null ? null : ratio(this.autoconsommation, this.consommation); }
  /** Prix moyen du kWh encore acheté (pondéré par les kWh achetés). */
  get prix_moyen_achat() { return this.b.avecSout ? ratio(this.depense_achat, this.soutirage) : null; }
  get couverture() { return ratio(this.heures_completes, this.heures_totales); }
}

/** Parcourt les heures de la période ; `cle(jour)` regroupe (mois, jour…) : Map clé → Cumul. */
export function regrouper(b, debut, fin, cle = () => "") {
  const r = b.reglages;
  const [i0, i1] = indices(b, debut, fin);
  const groupes = new Map();
  let jourPrec = null, kwc = 0, vente = 0;
  for (let i = i0; i < i1; i++) {
    const j = b.jour[i];
    if (j !== jourPrec) {
      jourPrec = j;
      kwc = kwcAu(r.panneaux, j);
      vente = prixAu(r.prix_vente, j);
    }
    const k = cle(j);
    if (!groupes.has(k)) groupes.set(k, new Cumul(b));
    groupes.get(k).ajouter(i, kwc, vente);
  }
  return groupes;
}

export const energie = (b, debut, fin) => regrouper(b, debut, fin).get("") ?? new Cumul(b);
export const parMois = (b, debut, fin) => regrouper(b, debut, fin, cleMois);
export const parJour = (b, debut, fin) => regrouper(b, debut, fin, (j) => j);

/** Le jour qui a le plus produit : [jour, kWh] (jours entièrement mesurés seulement). */
export function meilleurJour(b, debut, fin) {
  let m = null;
  for (const [j, c] of parJour(b, debut, fin)) {
    if (c.heures_completes === c.heures_totales && (m === null || c.production > m[1])) m = [j, c.production];
  }
  return m;
}

/** Durée de vie retenue pour le coût du kWh solaire. */
export const DUREE_VIE_ANS = 20;

/** Retour sur investissement, au dernier jour de données. Le rythme annuel est celui des 365 derniers jours (il faut
 * un an de production : les saisons pèsent trop pour extrapoler moins). */
export function investissement(b) {
  const r = b.reglages;
  const investi = investiAu(r.panneaux, b.dernier_jour);
  const total = energie(b, b.premier_jour, b.dernier_jour);
  const unAn = b.dernier_jour - b.premier_jour + 1 >= 365 ? energie(b, b.dernier_jour - 364, b.dernier_jour) : null;
  const economise = total.economies;
  const annuelle = unAn?.economies ?? null;
  const kwc = kwcAu(r.panneaux, b.dernier_jour);
  let annees = null;
  if (economise !== null && investi) {
    if (economise >= investi) annees = 0;
    else if (annuelle) annees = (investi - economise) / annuelle;
  }
  return {
    investi, economise, annuelle, kwc, depuis: b.premier_jour,
    part: economise === null ? null : ratio(economise, investi),
    annees_restantes: annees,
    rendement_annuel: unAn ? unAn.production_specifique : null,
    cout_kwh_solaire: unAn && unAn.production_specifique ? investi / (unAn.production_specifique * kwc * DUREE_VIE_ANS) : null,
    couverture_an: unAn ? unAn.couverture : null,
  };
}
