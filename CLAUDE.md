# Brain

Second cerveau personnel de Maxime : une app web installée en plein écran sur iPhone, organisée en modules.
« Brain » est le nom d'usage ; le dépôt s'appelle **Second Cerveau**.

HTML, CSS et modules JavaScript natifs, sans build ni npm. Données dans Supabase, utilisable hors ligne.
Plusieurs comptes, avec partage d'éléments entre eux.

- Site : https://maximecongard-hash.github.io/second-cerveau/ (GitHub Pages, branche `main`)
- Dépôt : https://github.com/maximecongard-hash/second-cerveau

## À lire selon le besoin

| Avant de… | Lire |
|---|---|
| toucher au code, chercher où se trouve quelque chose | **[ARCHITECTURE.md](ARCHITECTURE.md)** : son tableau « Où chercher » mène au bon chapitre |
| modifier, tester, publier, committer | **[AGENTS.md](AGENTS.md)** : règles de travail, style, visuel |
| proposer ou commencer une nouveauté | **[docs/PRD.md](docs/PRD.md)** : but, priorités, hors cadre |
| savoir où en est le projet dans la méthode du kit | [docs/AVANCEMENT.md](docs/AVANCEMENT.md). Le dossier parent contient `Contexte/`, `Ressources/` et `methode/`, hors du dépôt et en lecture seule |
| expliquer l'installation ou l'usage | [README.md](README.md) |

## Modules

| Module | Dossier | Rôle |
|---|---|---|
| Organisation | `gtd` | capture, tri de l'Inbox, actions, projets, Top 3 du jour, revues |
| Agenda | `agenda` | jour, semaine et mois, pour placer tâches, séances et temps de travail ; calendriers iCloud en lecture et écriture |
| Notes | `notes` | notes Markdown, dossiers, liens `[[ ]]`, signets |
| Sport | `sport` | préparer les séances, les faire en direct, import de la montre COROS, historique |
| Courses | `courses` | recettes, panier, plats de la semaine, liste de courses partagée avec le foyer |
| Bibliothèque | `library` | livres à lire, en cours et lus, avec note et avis |

Sport, Courses et Bibliothèque sont éteints par défaut (Réglages > Modules).
Autour de l'app : raccourcis iPhone, widget, Calendrier Apple, notifications.

## Compte agent

Claude a son propre compte dans Brain et peut lire et modifier les éléments de Maxime.

- Lire : `scripts/brain-read.sh`
- Écrire : `scripts/brain-write.sh --dry fichier.json`, montrer le résultat, puis sans `--dry` après accord.
- Identifiants dans `.env.local` : ne jamais les afficher, les copier ni les committer.
- Ne jamais tester sur le compte réel.

Détail : AGENTS.md, « Compte agent ».

## L'essentiel

- **Périmètre** : rien hors de [docs/PRD.md](docs/PRD.md). Une idée hors cadre ne se code pas : le dire à Maxime et proposer de la noter dans « App Brain ».
- **Visuel : au moins deux maquettes, et aucun code avant l'accord de Maxime.**
- **Nouvelle version** : changer `VERSION` (`js/core/config.js`) et `CACHE` (`sw.js`), sinon personne ne reçoit les changements.
- **Base de données** : seulement `supabase/schema.sql` ; c'est Maxime qui le colle dans Supabase.
- **Branches** : jamais de travail direct sur `main`. Une branche `type/sujet-court` (`feat`, `fix`, `refactor`, `docs`, `chore`), une PR, puis on la supprime. Détail : AGENTS.md, « Git et branches ».
- Avant un commit : `python3 scripts/check.py`. Committer, pousser et fusionner seulement sur demande.
- Textes de l'app en français, ton calme, sans point d'exclamation.
- Ce qui reste à faire et l'historique sont dans le projet « App Brain » de Brain, pas ici.
