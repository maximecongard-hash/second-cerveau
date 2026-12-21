# Brain (Second Cerveau) — récap projet

Point d'entrée de toute conversation sur ce projet. Lire ensuite **[AGENTS.md](AGENTS.md)** : stack,
architecture, modèle de données, règles de code, DA, sécurité et Git y sont détaillés et ne sont pas répétés ici.
Le [README.md](README.md) s'adresse à l'utilisateur final (installation Supabase, raccourcis iOS).

L'historique des versions n'est pas tenu ici : il est dans les messages de commit, les PR GitHub
et la frise du projet dans Brain.

## Ce qu'on construit

« Brain » est le nom d'usage de l'app ; le dépôt et le code s'appellent **Second Cerveau**.
PWA personnelle à plusieurs comptes, installée en plein écran sur iPhone : un second cerveau organisé
en **modules** dans une barre latérale. Le premier compte est l'administrateur et ajoute les autres ;
chaque compte a ses éléments et peut en partager (projets, notes, actions confiées, foyer des Courses).
Un compte agent permet à Claude de lire et d'écrire.

- **Organisation** (`gtd`) : le cœur. Capture rapide (app, bouton Action, Siri, partage, photo),
  tri de l'Inbox, actions par contexte, projets (sections, frise), Top 3 du jour, revue du soir et revue hebdo, Récap d'activité.
- **Agenda** (`agenda`) : grille horaire jour / semaine, placement d'une tâche, d'une séance ou d'un temps de travail sur un créneau.
- **Notes** (`notes`) : notes Markdown mises en forme pendant la saisie, liens `[[ ]]`, dossiers, carte des liens, signets.
- **Sport** (`sport`, désactivé par défaut) : séances de course et de renfo, mode direct, import COROS (FIT, TCX, GPX), historique.
- **Courses** (`courses`, désactivé par défaut) : recettes, panier, semaine et liste de courses partagées avec le foyer.
- **Bibliothèque** (`library`, désactivé par défaut) : livres, avis, couverture.

Autour de l'app : raccourcis iOS (`raccourcis/`), widget Scriptable (`widget/Brain.js`), abonnement Calendrier,
notifications Web Push, fond d'écran animé (quatre décors).

Stack : HTML + CSS + modules ES natifs, sans build ni npm. Données dans Supabase (table unique `items`,
RLS), hors ligne via localStorage + service worker.

## État actuel (21 décembre 2026)

- Version **0.51.0** (cache `sc-0.51.0`), schéma **28**, en ligne sur GitHub Pages (PR #34 et #35 fusionnées).
- Reste à faire par l'utilisateur pour que « confier une action » marche :
  1. coller `supabase/schema.sql` dans le SQL Editor (schéma 28 ; le 27 est déjà collé) ;
  2. redéployer la fonction `brain` (envoi des avis d'actions confiées).
- Branches : seule `main` reste, sur le Mac comme sur GitHub (ménage du 21 décembre 2026).
- Dépôt : https://github.com/maximecongard-hash/second-cerveau
- Site : https://maximecongard-hash.github.io/second-cerveau/

## À valider en vrai

Rien de ceci n'a été vérifié sur l'appareil ou avec les vraies données :

- **Partage** (0.50, 0.51) : partage réel avec la conjointe sur les deux iPhone, action confiée et sa notification.
- **iPhone** : raccourcis Capturer hors ligne (mode avion, photo), quatre décors, Bibliothèque (envoi d'une photo),
  curseur dans une longue note (0.49), séances de sport (écran allumé, son du minuteur), import depuis la feuille de partage COROS.
- **Widget Scriptable** : séances du jour et créneaux en colonnes (schéma 25), toucher qui ouvre l'app.
- **Calendrier** : créer un nouveau lien d'abonnement (Réglages > iPhone et Calendrier) et retirer l'ancien ;
  raccourci « Agenda Apple » ; supprimer sur Supabase les anciennes fonctions `send-reminders` et `add-user`.
  À confirmer avec l'utilisateur : peut-être déjà fait.
- **Courses** : synchro réelle de la semaine partagée entre les deux téléphones, photos visibles par l'invité du foyer.

## Pistes ouvertes

- **Partage, lot 4** : partager un domaine entier depuis l'écran Projets (la règle serveur le permet déjà).
- **Courses** : mode magasin, planning de repas dans l'Agenda, import de recette par URL.
- **Sport** : envoyer les séances vers la montre (export texte aujourd'hui ; FIT ou API non officielle à étudier).
  Strava est abandonné (API réservée aux abonnés, code parqué dans `git stash`).
- **Dictaphone** : mis de côté.
- **Risques connus** (README partie 10) : clé dans le chemin des photos, double répétition hors ligne, photos orphelines après purge.
- **Import Notion** : le script ponctuel (`build.py` → `import-notion.sql`) contient des données personnelles
  et n'est volontairement pas dans le dépôt.

## Lancer

```bash
python3 -m http.server 5173
```

Ouvrir `http://localhost:5173/` (plus de mode démo). Tester avec le compte agent : l'utilisateur se connecte
lui-même dans le navigateur de la session, Claude ne saisit jamais le mot de passe. Les écritures de test sont
marquées « TEST agent » et mises à la corbeille. Vérifier en largeur mobile (~390 px), en mode sombre et dans la console.

## Bonnes pratiques

- **Visuel : preview d'abord, aucun code avant validation.** Pour tout ce que l'utilisateur voit, au moins deux
  maquettes différentes, attendre son choix, puis coder (AGENTS.md, « Travail visuel »).
- **Chaque version** : `VERSION` dans `js/core/config.js` **et** `CACHE` dans `sw.js`. Sans nouvelle version,
  personne ne reçoit les changements.
- **Chaque nouveau fichier JS** : l'ajouter à `SHELL` dans `sw.js`. `python3 scripts/check.py` avant chaque commit.
- **Schéma** : modifier seulement `supabase/schema.sql` (idempotent) et `SCHEMA_VERSION` ; l'utilisateur le colle
  lui-même dans le SQL Editor Supabase.
- **Edge Function** : l'adresse se fixe à la création et distingue les majuscules. `Brain` répond 404 sur `/brain` :
  supprimer et recréer, renommer ne suffit pas.
- **Raccourcis iOS** : fichiers signés dans `raccourcis/`, refaits sur Mac par `python3 raccourcis/build.py`
  (clé d'accès demandée à l'installation, jamais dans les fichiers). Si `capture()`, l'URL ou la clé publique changent, les refaire.
- **Compte agent** : lire avec `scripts/brain-read.sh`, écrire avec `scripts/brain-write.sh [--dry] fichier.json`,
  toujours un `--dry` d'abord. Identifiants dans `.env.local`, jamais affichés (AGENTS.md, « Accès de l'agent aux données »).
- **Interface** en français, ton calme, pas de point d'exclamation.
- **Git** : une branche `release/x.y.z` ou `feat/…` par version, puis PR. Committer et pousser seulement sur demande.
  À chaque commit, mettre à jour le projet dans Brain (actions et frise).

## Tenir ce fichier à jour

Ne garder ici que l'état actuel, ce qui reste à valider et les pistes ouvertes. À la fin d'une conversation qui
change l'état du projet : mettre à jour « État actuel », retirer ce qui a été validé ou fait, ajouter les nouvelles
pistes. Le détail d'une version va dans le commit et la frise ; une règle technique durable va dans AGENTS.md.
