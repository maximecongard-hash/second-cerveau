# AGENTS.md — règles de travail

Comment travailler sur ce dépôt, pour tout agent de code. À lire avant de modifier quoi que ce soit.
Comment l'app est construite : [ARCHITECTURE.md](ARCHITECTURE.md). Installation et usage : [README.md](README.md).

## Stack et contraintes

- **Aucun build, aucune dépendance npm.** HTML + CSS + modules ES natifs (`<script type="module">`), servis tels quels.
  Ne pas introduire de framework, bundler, TypeScript ou package.json sans demande explicite.
- Seule dépendance externe : `@supabase/supabase-js` en UMD, version épinglée (`2.49.4`) chargée depuis jsDelivr
  dans `index.html` **et** listée dans `SHELL` de `sw.js`. Si la version change, modifier les deux.
- Cible principale : Safari iOS (PWA standalone). Tester aussi Chrome desktop (barre latérale fixe sur grand écran).
  Prévoir `env(safe-area-inset-*)`.

## Règles à ne pas casser

Le pourquoi et le détail sont dans ARCHITECTURE.md, chapitre 3.

- Le cœur n'importe jamais un module ; un module n'importe jamais un autre module. `state.js` n'importe rien.
- Écrire une donnée par `newItem()` + `saveItem()`, ou `patch()`. Jamais directement dans `S.items`.
- Tout texte de l'utilisateur passe par `esc()` ou `md()`.
- Clics et formulaires par `data-act` et `data-form`, pas d'écouteur par élément.
- Dates du jour par `today()` et `ymd()`, jamais `toISOString()`.
- Action destructive : `toast(message, annuler)`.

## Lancer et tester

```bash
python3 -m http.server 5173
```

- Ouvrir `http://localhost:5173/` et se connecter avec le compte agent : **l'utilisateur saisit lui-même le mot de passe**, jamais l'agent.
- Écritures de test seulement sur des éléments marqués « TEST agent », mis à la corbeille ensuite. Ne jamais tester sur le compte réel.
- Pas de tests automatisés de l'interface : vérifier à la main en largeur mobile (~390 px), en clair et en sombre, puis lire la console (une erreur d'import casse toute l'app).
- Partage : `python3 scripts/test-partage.py` (compte agent et compte de test `BRAIN_TEST_EMAIL` / `BRAIN_TEST_PASSWORD` dans `.env.local`).
- Sauvegarde : `/usr/bin/python3 scripts/test-sauvegarde.py` (bases locales, fausses données) ; à lancer aussi quand `schema.sql` change. Si `sauvegarde.py` change, relancer `sauvegarde.py installer`.
- Avant chaque commit : `python3 scripts/check.py`.

## Publier une nouvelle version

L'app se sert depuis le cache de sa version : **sans nouvelle version, personne ne reçoit les changements.**

1. Changer `VERSION` dans `js/core/config.js` **et** `CACHE` dans `sw.js`.
2. Ajouter chaque nouveau fichier de `js/` à `SHELL` dans `sw.js`.
3. Lancer `python3 scripts/check.py`, qui vérifie les deux.
4. Fusionner dans `main` : GitHub Pages met en ligne.

Ce que l'agent ne peut pas faire lui-même, à préparer puis à demander à l'utilisateur :

- **Schéma changé** : recoller `supabase/schema.sql` dans le SQL Editor (étapes dans ARCHITECTURE.md, chapitre 11).
- **Fonction `brain` changée** : la redéployer. L'adresse se fixe à la création et distingue les majuscules : une fonction créée « Brain » répond 404 sur `/brain`, il faut la supprimer et la recréer.
- **Raccourcis changés** (ou `capture()`, adresse, clé publique) : `python3 raccourcis/build.py` sur Mac, puis réinstaller sur l'iPhone.
- **Widget changé** : recopier son code dans Scriptable.

## Compte agent

L'agent a son propre compte Brain, avec accès en lecture et en écriture aux éléments du propriétaire (droits : ARCHITECTURE.md, chapitre 7).
Identifiants dans `.env.local` (`BRAIN_AGENT_EMAIL`, `BRAIN_AGENT_PASSWORD`), ignoré par Git : ne jamais les afficher, les recopier ni les committer.

- **Lire** : `scripts/brain-read.sh [since ISO8601]` donne en JSON tous les éléments accessibles, hors corbeille. Filtrer ensuite sur `kind`, `status`, `parent_id`.
- **Écrire** : `scripts/brain-write.sh [--dry] fichier.json`. **Toujours `--dry` d'abord**, montrer le résultat, écrire après accord. Le format complet est en tête du script :
  - recettes et produits dans le foyer (par défaut) ;
  - dans un projet existant (`"project": "titre"`) : actions, sections, frise, cocher (`done`), ranger (`move`), confier au propriétaire (`assign`) ;
  - n'importe quel élément : `"op": "create" | "update" | "trash"`.
- Projet absent : ne pas le créer, demander à l'utilisateur.
- Refus de la base : l'élément n'est pas accessible en écriture. Le dire, ne pas contourner.
- Ne rien modifier sans demande. Fichiers temporaires dans le scratchpad, pas dans le dépôt.

## Sécurité

- Jamais de clé `service_role` ni de secret dans le dépôt ; `config.js` ne contient que la clé publique.
- Jamais de clé d'accès ni de lien de calendrier réel dans le code, les sorties ou les commits.
- Toute nouvelle table a ses règles d'accès (RLS). Ne pas élargir ce qu'on peut faire sans compte (ARCHITECTURE.md, chapitre 10).

## Style de code

- Suivre le style existant : JS compact, fonctions courtes, fonctions fléchées pour les sélecteurs,
  gabarits HTML en template strings, sections séparées par `// ---`, commentaires brefs **en français**.
- Exports nommés uniquement. Chemins d'import relatifs avec l'extension `.js`.
- CSS : utiliser les variables de `:root` (`--bg`, `--surface`, `--text`, `--muted`, `--line`, `--accent`…).
  Pas de couleur en dur dans les règles de composants. Chaque nouveau token a sa valeur claire **et** sombre.
- Textes d'interface : verbes d'action courts (« Noter », « Trier », « Reporter à demain »), pas de point d'exclamation,
  pas de vocabulaire culpabilisant.

## Travail visuel : preview d'abord, code ensuite

Règle de l'utilisateur, non négociable. Elle vaut pour tout ce qui change ce que l'utilisateur **voit** : widget, nouvel écran, refonte d'une vue, composant, couleurs, icônes, mise en page.

1. **Aucun code avant validation.** Ne rien écrire ni modifier dans le dépôt tant qu'un visuel n'est pas choisi.
2. **Au moins deux propositions** différentes à chaque fois (pas deux variantes de couleur : deux vraies idées). Exception : l'utilisateur demande explicitement un changement très précis (« mets ce bouton en bleu », « décale ce texte ») : une seule preview suffit, voire aucune si c'est trivial.
3. **Forme de la preview** : maquette visible (aperçu intégré à la conversation ou page HTML dans le scratchpad, ouverte dans le navigateur), en largeur iPhone (~390 px), avec les couleurs et polices de la DA « carnet » (voir plus bas), en clair et en sombre si le rendu change. Données réalistes, en français.
4. **Présenter simplement** : ce que chaque idée change pour l'utilisateur, pas comment elle sera codée. Donner une recommandation.
5. **Boucle** : l'utilisateur choisit, demande des retouches, la preview est refaite. Le code ne commence qu'après un « je valide » clair sur un modèle précis.
6. Après le code, vérifier que le résultat ressemble au modèle validé (compte agent, ~390 px, mode sombre).

## Direction artistique

La DA « carnet » est appliquée depuis la version 0.4.0. Document de référence :
https://claude.ai/artifact/GDJhpTebTDvzqBzd2wZQ3g

- **Couleurs** : papier mat (`--bg`), feuille (`--surface`), encre bleu-noir (`--text`), encre bleue (`--accent`)
  réservée à ce qui se clique, surligneur (`--hl`) réservé au Top 3. Pas de rouge pour les compteurs.
- **Typo** : Newsreader (`--f-display`) pour les titres d'écran, les notes, la capture et les questions de tri ;
  Instrument Sans (`--f-ui`) pour l'interface ; IBM Plex Mono (`--f-mono`) pour les heures, durées, contextes,
  compteurs et en-têtes de section (petites capitales espacées). Polices chargées depuis Google Fonts dans
  `index.html` et mises en cache par `sw.js`.
- **Formes** : filets fins plutôt que cartes, rayon 8 px maximum, ombres discrètes. Exception validée : les Réglages,
  en groupes arrondis (14 px) avec icônes en couleur, comme sur l'iPhone, et Organisation (« mosaïque ») : cartes
  pleines de 14 px posées sur le décor, une tuile de couleur par projet. Sur téléphone, tous les modules posent aussi
  leur contenu sur des cartes pleines (12 px, `skin`, voir ARCHITECTURE.md). Action principale en encre pleine
  (`.btn.primary`, `.fab`, `.foot-bar`), filtres actifs en encre pleine (`.chip.on`).
- Le surligneur ne s'anime que sur la classe `.hl.draw` : le rendu reconstruit le DOM à chaque changement,
  une animation permanente rejouerait à chaque saisie.

## Git et branches

Méthode : **GitHub Flow**. `main` est la seule branche permanente et correspond à ce qui est en ligne. Tout le reste est une branche courte, fusionnée par une PR puis supprimée.

### Nom : `type/sujet-court`

Minuscules, sans accent ni espace, mots séparés par des tirets, 2 à 4 mots. Exemple : `feat/courses-photo`.

| Type | Pour | Nouvelle version (`VERSION` et `CACHE`) |
|---|---|---|
| `feat/` | nouvelle fonction ou changement visible | oui, le 2e chiffre : 0.51.0 → 0.52.0 |
| `fix/` | correction de bug | oui, le 3e chiffre : 0.51.0 → 0.51.1 |
| `refactor/` | réécriture sans effet visible | oui, le 3e chiffre |
| `docs/` | documentation seule | non |
| `chore/` | outils, scripts, ménage | non, sauf si un fichier servi par l'app change |
| `release/x.y.z` | réunir plusieurs branches dans une même version | oui, le numéro de la branche |

Une branche créée automatiquement par un outil (`claude/…`) est renommée avant d'être poussée.

### Déroulé

1. **Partir de `main` à jour** : `git switch main && git pull`, puis `git switch -c type/sujet`.
2. **Un seul sujet par branche.** Un autre sujet en cours de route : une autre branche.
3. **Committer** par petites étapes cohérentes, après `python3 scripts/check.py`.
4. **Pousser et ouvrir une PR** vers `main` : ce qui change, ce qui a été testé, ce qui ne l'a pas été, ce que l'utilisateur doit faire (schéma, fonction `brain`, raccourcis).
5. **Fusionner avec l'accord de l'utilisateur**, par un commit de fusion (« Create a merge commit »). Fusionner met en ligne.
6. **Supprimer la branche** juste après, sur GitHub et en local, avec son dossier de travail (worktree) s'il y en a un.

### Interdits

- Committer ou pousser directement sur `main`.
- Forcer un envoi (`push --force`) sur `main` ou sur une branche partagée.
- Réutiliser une branche déjà fusionnée : en créer une nouvelle.
- Supprimer une branche sans avoir vérifié que `git log main..branche` est vide.

### Commits

- Messages courts, en français.
- Committer, pousser et fusionner seulement sur demande.
- À chaque commit, mettre à jour le projet « App Brain » dans Brain (actions et frise).

## Tenir la documentation à jour

Chaque information a une seule place :

| Quoi | Où |
|---|---|
| ce qu'est l'app, modules, par où commencer | CLAUDE.md |
| but, priorités et hors cadre | docs/PRD.md, modifié seulement avec l'accord de l'utilisateur |
| comment c'est construit | ARCHITECTURE.md, dans le même commit que le code |
| comment travailler | AGENTS.md |
| ce qui reste à faire ou à tester, historique des versions | projet « App Brain » dans Brain (actions et frise) |
| installation et usage | README.md |

Pas d'historique ni de numéro de version dans CLAUDE.md, AGENTS.md et ARCHITECTURE.md.
