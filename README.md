# Solarr

**Production de vos panneaux solaires.** À utiliser en ligne : **[hugz.github.io/Solarr](https://hugz.github.io/Solarr/)**.

Que produisent mes panneaux, et qu'est-ce qu'ils me rapportent ? Solarr reprend, heure par heure, ce qu'ont mesuré
les compteurs de l'installation et en tire :

- la **production** et le **rendement** (kWh produits par kWc installé) ;
- le **taux d'autoconsommation** (part de la production consommée sur place) et le **taux d'autosuffisance**
  (part de la consommation de la maison venue des panneaux) ;
- les **économies** (électricité qu'on n'a pas eu à acheter, au prix de son contrat EDF heure par heure, surplus
  vendu) et le **retour sur investissement** (déjà remboursé, années restantes, coût du kWh solaire) ;
- une **simulation d'agrandissement** : ce qu'auraient produit et rapporté plus de panneaux, avec la même
  consommation et le même soleil.
- une **simulation de batterie** : ce qu'une batterie aurait rapporté en gardant le surplus pour le soir, en combien de
  temps elle serait remboursée, combien elle servirait mois par mois, et quelle capacité serait la plus rentable.

## Ce qu'il faut

- **Un compteur de production** (obligatoire) : l'énergie produite par les panneaux, cumulée, par exemple un module
  de mesure sur la ligne des panneaux suivi par **Home Assistant**.
- **L'injection** (surplus envoyé au réseau) et **l'achat au réseau**, pour l'autoconsommation, l'autosuffisance et
  les économies : un compteur de Home Assistant, ou la courbe de 30 minutes du **compteur Linky** (pour l'achat).

Fichiers acceptés (l'app reconnaît le format au dépôt, plusieurs fichiers à la fois) :

- **Home Assistant** : panneau *Historique*, choisir les compteurs et la période, puis *Télécharger les données*
  (CSV `entity_id,state,last_changed`). Le rôle de chaque compteur (production, injection, achat, ignoré) est deviné
  d'après son nom et se corrige dans l'assistant ; ses dates peuvent être limitées (capteur en panne, par exemple).
- **Linky**, au choix : `mes-puissances-atteintes-30min.csv` de l'espace client EDF (dans le zip téléchargé), ou
  `conso-courbe-30min_….csv` du compte Enedis.
- **Fichier `solarr.csv`**, pour des mesures venues d'ailleurs (onduleur, autre compteur, plusieurs formats) :
  l'assistant donne un texte à copier dans une IA capable d'exécuter du code (Claude, ChatGPT…), avec ses fichiers
  (3 au plus) ; elle rend un fichier `date,production_kwh,soutirage_kwh,injection_kwh` (heure de Paris, kWh par heure,
  case vide = inconnu). **Par ce chemin, les fichiers sont envoyés au service d'IA choisi**, pas à Solarr. Un nouveau
  `solarr.csv` remplace le précédent, après confirmation.

À chaque heure, l'achat au réseau vient du Linky s'il est là, sinon du compteur de Home Assistant. Une heure où un
compteur manque n'est pas comptée ; la part des heures mesurées est affichée.

À l'ouverture, un assistant en cinq écrans : un par fichier (**la production solaire**, puis **l'injection** et
**la consommation depuis le réseau**, qu'on peut passer), **les panneaux** (date de mise en service, puissance
en Wc, coût ; une ligne par agrandissement) et **les prix** : le contrat d'électricité (une ligne par changement
d'offre ou de puissance) et le prix de vente du surplus. Tout se modifie ensuite depuis l'onglet *Réglages*.

## Le prix du kWh acheté

Chaque kWh produit et consommé sur place est un kWh qu'on n'a pas acheté : il est compté **au prix du contrat à
cette heure-là**, comme sur la facture.

- **Offres EDF** (Base, HP/HC, Tempo, Zen Estival, EJP, Zen Week-End et Zen Week-End Plus) : offre, puissance
  souscrite, heures creuses du compteur (éventuellement différentes l'été) ou jour choisi. Prix des tarifs
  réglementés d'après l'historique de la CRE, offres de marché saisies à la main (`tarifs/`), vraies couleurs Tempo
  (RTE) et jours EJP ; les changements de prix s'appliquent à leur date.
- **Autre fournisseur** : un prix moyen du kWh, TTC.

L'abonnement n'est pas compté (les panneaux ne le changent pas). Ajouter une offre : `offres/LISEZMOI.md`.

## Ce qu'il montre

- *Synthèse* : production et rendement, schéma des flux (panneaux, maison, réseau), autoconsommation et
  autosuffisance, économies, remboursement des panneaux.
- *Évolution mensuelle* : production, consommation, taux et rendement, mois par mois.
- *Jour par jour* : une semaine, puis le détail heure par heure d'un jour.
- *Agrandissement* : la même année refaite avec une puissance plus grande (sans ou avec la batterie de l'onglet
  *Batterie*), gain par an et durée de remboursement de
  l'ajout.
- *Batterie* : la même année refaite avec une batterie (capacité, coût, puissance de charge et de décharge,
  rendement, durée de vie), avec les panneaux d'aujourd'hui ou agrandis : gain par an, remboursement, cycles, coût du
  kWh rendu, utilisation mois par mois, gain selon la capacité.

## Vos données ne quittent pas votre ordinateur

Solarr est un **site statique** en JavaScript : **tout le calcul se fait dans votre navigateur**. Les fichiers déposés
sont lus sur place, **rien n'est envoyé à un serveur**.

Les fichiers eux-mêmes ne sont jamais conservés : l'app n'en garde que les mesures horaires (dates et kWh, sans n° de
compteur) et les réglages, dans le stockage de votre navigateur, pour les retrouver à la visite suivante. Un bouton
de l'onglet *Réglages* les efface. Le serveur ne contient que le code du site.

## En ligne

**[hugz.github.io/Solarr](https://hugz.github.io/Solarr/)** : publié par GitHub Pages
(`.github/workflows/publication.yml` : tests, mise à jour des données publiques toutes les 6 h, publication).

## Installation chez soi

### Avec Docker

Dans un dossier vide, créer un fichier `docker-compose.yaml` (modèle : [`docker-compose.exemple.yaml`](docker-compose.exemple.yaml)), puis :

```
mkdir donnees && sudo chown 1000:1000 donnees
docker compose up -d --build
```

Puis ouvrir `http://<adresse de la machine>:8503`. Le conteneur sert le site et tient à jour les données publiques
(grilles de la CRE, couleurs Tempo, jours EJP) dans `donnees/`, au démarrage puis toutes les 6 heures. Identifiants
de l'API RTE facultatifs (`CLIENT` et `SECRET` dans `secrets.env`) ; sans eux, une source publique des couleurs
Tempo. Il peut être exposé sur internet derrière un proxy HTTPS : il ne reçoit jamais les données des visiteurs.

### Sur un hébergeur de pages statiques

Le dépôt **est** le site : `index.html` à la racine, sans étape de construction. Seules les données publiques
(`donnees/`) sont à tenir à jour avec `node outils/maj-donnees.mjs --donnees <dossier>` : la tâche de publication sur
GitHub Pages (`.github/workflows/publication.yml`) le fait toutes les 6 heures (identifiants RTE facultatifs : secrets
`CLIENT` et `SECRET` du dépôt).

## Limites

- Les économies ne comptent ni l'abonnement, ni les remises ou promotions : un ordre de grandeur, pas une facture.
  Une heure dont le prix est inconnu (couleur Tempo pas encore publiée…) prend le prix moyen du contrat, et c'est
  signalé.
- La simulation suppose que les nouveaux panneaux produisent comme les anciens (même orientation, même ombre) et que
  la maison consomme pareil ; calculée heure par heure, elle surestime un peu ce qui serait consommé sur place.
- La simulation de batterie, heure par heure elle aussi, est un peu optimiste ; elle ne compte ni l'usure de la batterie
  ni sa consommation propre.
- Le retour sur investissement au rythme annuel demande au moins un an de mesures.

## Développement

```
node --test tests/               # tests
node outils/maj-donnees.mjs      # données publiques dans donnees/
node outils/serveur.mjs          # le site sur http://localhost:8080
```

### Modifier le texte pour l'IA

Le texte proposé à l'étape *Fichiers* est dans [`prompts/texte-ia.txt`](prompts/texte-ia.txt) (l'app le charge, il
n'est pas recopié dans le code). Première ligne : `version N · AAAA-MM-JJ`, puis une ligne vide, puis exactement le
texte à copier.

1. Modifier le texte, augmenter la version et mettre la date du jour sur la première ligne.
2. Lancer les tests (`node --test tests/`) : ils vérifient la forme du fichier et que le texte demande toujours
   l'en-tête lu par Solarr (`date,production_kwh,soutirage_kwh,injection_kwh`, dans `moteur/formats/solarr.js`).
3. Commiter.

## Licence

Le code de Solarr est sous **licence MIT** (`LICENSE`). Données publiques : tarifs réglementés de la CRE (open
data, data.gouv.fr), couleurs Tempo de RTE, jours EJP relevés par jourtempo.fr. Éléments repris, sous leur propre
licence :

- Police **Source Sans 3** (Adobe), licence SIL Open Font License 1.1 : `assets/police/OFL.txt`.
- Icônes **Material Symbols** (Google), licence Apache 2.0 : `app/icones.js`, texte de la licence dans
  `assets/LICENCE-icones.txt`.
