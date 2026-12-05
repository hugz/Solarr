// Simulation d'un agrandissement : le bilan refait comme si une autre puissance avait été installée.
//
// Chaque heure complète : production × (kWc simulés ÷ kWc installés ce jour-là). La consommation de la maison ne
// change pas. La production en plus sert d'abord la part de la consommation encore achetée au réseau, le reste est
// injecté :
//   autoconsommation simulée = min(consommation, autoconsommation + production en plus)
// Limite : le calcul se fait heure par heure ; au sein d'une heure, la production et la consommation ne tombent pas
// forcément au même moment : l'autoconsommation simulée est donc un plafond (un peu optimiste).

import { investiAu, kwcAu } from "./reglages.js";

/** Le bilan simulé (mêmes champs que moteur/bilan.js) ; null sans injection ni achat au réseau mesurés. `cout` : prix
 * de l'agrandissement, ajouté à l'investissement. */
export function simuler(b, kwc, cout = 0) {
  if (!b.avecInj || !b.avecSout || !(kwc > 0)) return null;
  const r = b.reglages;
  const prod = new Float64Array(b.n).fill(NaN), inj = new Float64Array(b.n).fill(NaN), sout = new Float64Array(b.n).fill(NaN);
  for (let i = 0; i < b.n; i++) {
    if (!b.complet[i]) continue;
    const installe = kwcAu(r.panneaux, b.jour[i]);
    const p = b.prod[i], auto = Math.max(0, p - b.inj[i]);
    const conso = b.sout[i] + auto;
    const p2 = installe ? (p * kwc) / installe : p;
    const auto2 = p2 >= p ? Math.min(conso, auto + (p2 - p)) : Math.min(auto, p2);
    prod[i] = p2;
    inj[i] = p2 - auto2;
    sout[i] = conso - auto2;
  }
  const panneaux = [{ depuis: r.panneaux[0].depuis, kwc, cout: investiAu(r.panneaux, b.dernier_jour) + cout }];
  return { ...b, prod, inj, sout, reglages: { ...r, panneaux }, simule: { kwc, cout } };
}

/** Puissance installée au dernier jour. */
export const kwcActuel = (b) => kwcAu(b.reglages.panneaux, b.dernier_jour);
