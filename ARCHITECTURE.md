# Architecture de Brain

Comment l'app est construite. Les règles de travail (style, visuel, Git, publication) sont dans [AGENTS.md](AGENTS.md).
Ce document décrit l'état actuel, sans historique. Quand le code et ce document se contredisent, le code a raison : corriger le document.

## Où chercher

| Je cherche… | Chapitre |
|---|---|
| comment les morceaux s'assemblent | [1. Vue d'ensemble](#1-vue-densemble) |
| dans quel fichier se trouve quelque chose | [2. Fichiers](#2-fichiers) |
| comment un écran s'affiche, réagit à un clic, enregistre | [3. Cœur de l'app](#3-cœur-de-lapp) |
| les colonnes, les types d'éléments, le contenu de `meta` | [4. Données](#4-données) |
| l'envoi, la réception, le hors ligne, le cache | [5. Synchro et hors ligne](#5-synchro-et-hors-ligne) |
| un module précis (Organisation, Agenda, Notes, Sport, Courses, Bibliothèque) | [6. Modules](#6-modules) |
| qui voit quoi, confier une action, le compte agent | [7. Comptes, partage et droits](#7-comptes-partage-et-droits) |
| les tables, fonctions SQL, tâches planifiées, la fonction `brain` | [8. Serveur Supabase](#8-serveur-supabase) |
| raccourcis iPhone, widget, Calendrier, notifications | [9. Autour de l'app](#9-autour-de-lapp) |
| ce qui protège les données | [10. Sécurité](#10-sécurité) |
| ajouter un module, une colonne, une table | [11. Recettes](#11-recettes) |

## 1. Vue d'ensemble

```
iPhone / Mac                                      Supabase
┌──────────────────────────────┐                  ┌──────────────────────────────┐
│ App (PWA, GitHub Pages)      │   sync.js        │ Base : table items + droits  │
│  modules → cœur → état S     │ ◄──────────────► │ Photos : bucket captures     │
│  localStorage, service worker│                  │ Fonction brain               │
└──────────────────────────────┘                  │ pg_cron : chaque minute, nuit│
  Raccourcis, widget ───── clé d'accès ─────────► │ capture(), widget_today()…   │
  Calendrier Apple ◄────── lien ICS ───────────── │ brain/calendrier             │
  Notifications ◄───────── Web Push ───────────── │ brain/reminders              │
                                                  └──────────────────────────────┘
```

Quatre idées suffisent pour s'y retrouver :

1. **Sans build** : HTML, CSS et modules ES servis tels quels. Seule dépendance : `@supabase/supabase-js` 2.49.4, depuis jsDelivr.
2. **Une seule table `items`** : tâche, note, recette, séance… chaque ligne a un type, `kind`.
3. **Local d'abord** : l'app lit et écrit dans l'état `S`, gardé sur l'appareil ; la synchro passe derrière.
4. **Cœur et modules** : un module s'enregistre auprès du cœur. Le cœur n'importe jamais un module, un module n'importe jamais un autre module.

## 2. Fichiers

### Racine

| Chemin | Rôle |
|---|---|
| `index.html` | coquille : `#app`, feuille modale `#sheet`, `#toast`, polices et scripts |
| `styles.css` | tous les styles ; couleurs en variables dans `:root`, version sombre par `prefers-color-scheme` |
| `config.js` | adresse et clé **publique** Supabase (`window.SC_CONFIG`) |
| `sw.js` | service worker : cache de la version (`CACHE`, `SHELL`), réception des notifications |
| `manifest*.webmanifest`, `icons/` | installation sur l'écran d'accueil, deux icônes (Encre, Papier) |
| `decor/` | images des fonds 3D « Bivouac au lac » et « Nuit étoilée » (`bivouac-nuit-…`) : trois états de la semaine en vertical et en large, planche des flammes commune |
| `js/main.js` | point d'entrée : cœur, puis modules (cet ordre est celui de la barre par défaut), puis `init()` |
| `supabase/schema.sql` | toute la base, seul fichier SQL, relançable sans risque |
| `supabase/functions/brain/index.ts` | la seule fonction serveur |
| `raccourcis/` | raccourcis iOS signés, fabriqués par `build.py` (sur Mac) |
| `widget/Brain.js` | widget Scriptable |
| `scripts/` | `check.py` (avant commit), `brain-read.sh` et `brain-write.sh` (compte agent), `test-partage.py`, `sauvegarde.py` et `test-sauvegarde.py` (copie chiffrée, README partie 12), `bivouac/` (scène 3D qui a produit `decor/` : `serve.py`, puis `render()` et `sprite()` dans la console de la page) |

### Cœur (`js/core/`)

| Fichier | Rôle |
|---|---|
| `config.js` | `VERSION`, `SCHEMA_VERSION`, client Supabase `sb` (délai de 30 s sur la base), clé localStorage |
| `state.js` | état `S`, `DEFAULT_PREFS`, `ITEM_DEFAULTS` (colonnes et valeurs par défaut). N'importe rien |
| `store.js` | lire et écrire : `newItem`, `saveItem`, `patch`, `live` / `ofKind`, droits (`roleOf`, `canEdit`), liens, sauvegarde locale |
| `sync.js` | cycle de synchro, pastille d'état, contrôle de l'installation (`checkInstall`) |
| `modules.js` | registre des modules ; **la liste complète des propriétés d'un module est en tête de ce fichier** |
| `ui.js` | route, rendu, barre latérale, feuille modale (`openEditor`, `renderEditor`, `sheetHead`), `toast` et annulation |
| `views.js` | recherche, Réglages (accueil `settingsGroups`, une page par groupe, raccourcis du haut `settingsTiles`), connexion |
| `iphone.js` | Réglages > iPhone : raccourcis, widget (préférence `widget`), clés d'accès |
| `keys.js` | raccourcis clavier : ceux de toute l'app (N, ⌘ K, 1 à 9, ?), l'appel de ceux des modules (`keys`, `quickAdd`) et la liste ouverte par « ? » ou par les Réglages (`keyHelp`, action `keys-help`) |
| `events.js` | écouteurs globaux, liens `#/open/<id>` et `#/settings/<groupe>`, reprise au premier plan |
| `links.js` | tous les liens réunis (`allEdges`, `edgesOf`, types `RELS`, `setRel`, `unrelate`), bloc « Liés », feuille « Lier à… » (pastilles par type, sans les actions terminées ; le projet d’une note ou d’un signet est un lien comme un autre ; la liste des notes les range d’abord par projet, puis par dossier), `[[liens]]`, épingle |
| `share.js` | feuilles « Partager » et « Confier à… », sélecteurs d'éléments reçus (`received`, `forMe`, `myAgendaItems`) |
| `users.js` | Réglages > Compte et > Utilisateurs |
| `images.js` | photos : réduction à 1600 px, envoi, adresses signées |
| `push.js` | abonnement de l'appareil aux notifications |
| `scene.js`, `decors.js` | fond d'écran : score de sérieux des 7 derniers jours, et décors : quatre dessinés, un en couleurs seules, deux en 3D |
| `util.js` | dates, formats, `esc()`, `md()`, icônes `I`, petits gabarits |
| `boot.js` | `init()` : cache affiché, session vérifiée, service worker |

Les fichiers des modules sont décrits au [chapitre 6](#6-modules).

## 3. Cœur de l'app

### État `S` (`state.js`)

| Champ | Contenu |
|---|---|
| `items` | Map id → élément. Ne jamais la modifier à la main |
| `prefs` | préférences synchronisées (celles des modules y sont ajoutées par `registerModule`) |
| `shares`, `grants`, `people` | partages visibles, propriétaires dont je suis le compte agent, comptes connus |
| `dirty` | id → champs à envoyer (`null` = ligne entière) |
| `stuck` | lignes que la base n'a pas acceptées (hors problème de droit), gardées de côté |
| `cursor`, `lastFullRead` | repères de la synchro |
| `ui` | affichage seulement, ni gardé ni synchronisé |

La barre des modules ramène à la dernière page vue dans chaque module, à la même hauteur (`S.ui.last`, `resume()` dans `ui.js`) ; toucher le module déjà ouvert ramène à son accueil.

### Écrire une donnée

- Élément neuf : `newItem()` puis `saveItem()`. Élément existant : `patch(id, champs)`.
- `patch` note les champs modifiés : seuls ceux-là écrasent le serveur. `saveItem(it)` sur un élément existant, sans `{ fields }`, renvoie la ligne entière et peut écraser un autre appareil.
- Dans un éditeur, passer par `setField()` : le cœur l'envoie au module propriétaire du `kind`.
- `meta` part en entier : le recopier avant de changer une clé (`{ ...it.meta, clé: valeur }`).
- Préférences : `savePrefs()`, ou `touchPrefs()` pendant une synchro.
- Supprimer = `status: 'trashed'`.

### Lire

- `live()` et `ofKind(k)` : **mes** éléments. `liveAll()` et `ofKindAll(k)` : avec ceux qu'on m'a partagés.
- `linked(id)` : éléments liés, dans les deux sens. `mentionsOf(it)` : ceux qui citent `[[titre]]`.
- `edgesOf(id)` (`core/links.js`) : tous les liens d'un élément, un seul par paire, qu'ils viennent d'un texte (`[[titre]]`), de « Lier à… » (`links`) ou d'une précision (`meta.rels`). Cartes et compteurs s'en servent : ne pas relire ces trois sources à part.

### Afficher

- Route par hash `#/vue/argument`. Une vue est une fonction qui renvoie `{ title, html }`, avec au besoin `back` ou `up` (retour), `right`, `menu` (à la place de ⋯), `compact` et `sub` (en-tête avec sous-ligne), `foot` (barre fixe en bas, hors de `main`), `fab`, `fabLabel` et `fabExtra` (barre d'ajout en bas, et un bouton à sa gauche), `dock` (fiche ancrée, voir plus bas) ; vue inconnue ou module éteint : accueil du premier module actif.
- `queueRender()` regroupe les rendus. Le HTML est reconstruit à chaque fois : ne rien garder dans le DOM.
- **Présentation sur téléphone** (`skin`, moins de 900 px, fin de `styles.css`) : `cards` pose chaque élément sur une carte pleine (`.grp` : une carte par rayon, lignes séparées par un filet), `leaf` pose la vue entière sur une seule carte (Agenda). Aucun texte ne doit rester directement sur le décor : tout nouveau bloc d'une vue `cards` s'ajoute à la liste des cartes. Sans `skin`, la feuille translucide laisse passer 20 % du décor.
- **Fiche ancrée** (`dock`, texte du volet vide) : la vue garde sa liste à gauche et la fiche `#sheet` reste ouverte à droite, sans voile. `S.ui.dock` retient la fiche ouverte par vue. Après chaque rendu, `refreshDock()` la rouvre, ou la redessine si elle a changé ailleurs, jamais pendant une saisie. Une feuille sans élément (menu, dossier) passe par-dessus : `showSheet({ over: true })`. Dans l'app, ouvrir depuis une liste (`fresh`) ne crée pas de retour.
- Texte de l'utilisateur : toujours `esc()`, ou `md()` pour le Markdown ; adresse : `webUrl()` ou `urlCard()`.

### Réagir

- Écouteurs globaux seulement. Clic : `data-act="nom"` → `ACTS`. Formulaire : `data-form="nom"` → `FORMS`. Le module les déclare dans `acts` et `forms`.
- Les éditeurs enregistrent au fil de la saisie ; « Supprimer » est ajouté par `renderEditor()` (sauf `keepKinds`).
- Action destructive ou de tri : `toast(message, annuler)`.
- Raccourcis clavier (`keys.js`) : inactifs pendant une saisie et quand une feuille est ouverte, sauf `typing` et `sheet`. Aucun ne supprime. Les chiffres sont lus à leur place sur le clavier (`e.code`), pour les claviers français.

### Crochets entre modules

Un module alimente les écrans des autres en déclarant une propriété, jamais par un import :

| Propriété | Effet |
|---|---|
| `schedulable`, `createKinds`, `createAt` | ses éléments se placent, ou se créent, dans l'Agenda |
| `endNotify` | notification à la fin du créneau |
| `quickAdd`, `keys`, `keyHelp` | touche N, raccourcis clavier dans ses vues, et leurs lignes dans la liste « ? » |
| `todayRows`, `eveningHtml`, `reviewStep` | ajoute à Aujourd'hui, à la revue du soir, à la revue hebdo |
| `settings`, `notifSettings`, `accessSettings` | ajoute aux Réglages |
| `settingsMeta`, `tint`, `settingsTile` | valeur à droite de sa ligne et couleur de son icône dans les Réglages, raccourci en haut de l'accueil |
| `afterSync`, `onResume` | après chaque synchro, au retour au premier plan |

### Dates

Chaînes locales `YYYY-MM-DD` avec `today()`, `ymd()`, `addDays()`, `parseYmd()`. Pas de `toISOString()` pour un jour : il décale selon le fuseau.

## 4. Données

### Colonnes de `items`

| Groupe | Colonnes |
|---|---|
| Identité | `id`, `user_id` (ne change jamais), `kind`, `status`, `source`, `created_at`, `updated_at` (fixé par le serveur) |
| Contenu | `title`, `body`, `url`, `image_path`, `tags`, `pinned`, `meta` (jsonb, propre au `kind`) |
| Relations | `parent_id` (rangé dans), `links` (lié à) |
| Planification | `scheduled_date`, `scheduled_time`, `duration_min`, `due_date`, `day_order`, `focus` (Top 3, de 1 à 3), `recurrence` |
| Organisation | `contexts`, `energy`, `waiting_for`, `outcome`, `review_date` |
| Rappels | `remind_at`, `reminded_at`, `end_at` (calculé par l'app), `end_notified_at` |
| Temps et fin | `spent_sec`, `timer_started_at`, `completed_at`, `completed_by` |

`status` : `active`, `waiting`, `someday`, `done`, `trashed`, `clarify`.
`recurrence` : `daily`, `weekdays`, `weekly`, `monthly`, `yearly`, `monthday:25`, `nth:1:6` (1er samedi ; 5 = dernier).

### Types d'éléments (`kind`)

| `kind` | Module | C'est | Contenu de `meta` |
|---|---|---|---|
| `inbox` | gtd | capture à trier | |
| `task` | gtd | action | `sec` (section), `next` (à suivre), `postponed` (reports), `assignee`, `assign_note`, `assign_share` |
| `project`, `area` | gtd | projet, domaine | projet : `color`, `icon` |
| `section` | gtd | section d'un projet | `sup` (section parente) |
| `plog` | gtd | entrée de frise, récit dans `body` | `types[]` (`feature`, `code`, `fix`, `design`), `date`, `version` |
| `work` | gtd | temps de travail sur un projet | `task` (action, facultative) |
| `note` | notes | note Markdown | `folder` (« Jardin/Arbres »), `group` (livre ou projet choisi comme groupe), `rels` (type des liens, voir 6.6) |
| `bookmark` | notes | signet : `active` à lire, `done` lu | |
| `workout` | sport | séance prévue | `sport`, `goal`, `blocks` ou `exercises`, `result`, `tpl`, `manualDur` |
| `workout_log` | sport | séance faite, copie figée | comme `workout`, sans `tpl` ; `result.ext_id` si importée |
| `workout_tpl`, `program` | sport | modèle, semaine type | contenu de séance ; `plan`, `weeks` |
| `recipe` | courses | recette, étapes dans `body` | `servings`, `seasons`, `ingredients[]` (`id`, `qty`, `unit`, `name`) |
| `shop_item` | courses | produit de la liste | `qty`, `unit`, `aisle`, `store`, `price`, `from` (recettes d'origine)… |
| `week_dish` | courses | plat de la semaine | `rid` (recette), `parts` |
| `foyer` | courses | racine partagée des Courses | |
| `book` | library | livre, avis dans `body` | `author`, `rating`, `reading`, `started`, `map` (carte des notes, voir 6.6) |

La base accepte tout `kind` en minuscules : un nouveau type ne demande pas de changer le schéma.

### Relations

- **Rangé dans** (`parent_id`) : domaine > projet > action, section, frise, créneau, note… Une action garde toujours son projet comme parent ; sa section est dans `meta.sec`.
- **Lié à** (`links`) : stocké d'un seul côté, lu dans les deux sens. Passer par `link()`, `unlink()`, `linkedIds()`.

Ces deux relations décident aussi du partage : [chapitre 7](#7-comptes-partage-et-droits).

## 5. Synchro et hors ligne

### Le cycle (`sync()` dans `sync.js`)

Rien ne part sans session valide : sans compte, la base répondrait « rien », ce qui ressemblerait à des suppressions.

1. **Envoi** : les lignes modifiées sont relues sur le serveur, fusionnées avec mes champs, puis envoyées par lots. Droit insuffisant : ma modification est abandonnée et la version du propriétaire revient. Autre erreur de la base : la ligne attend dans `S.stuck`. Le reste passe.
2. **Préférences** : fusion clé par clé avec `S.prefsBase`.
3. **Réception** : lignes dont `updated_at` dépasse le curseur, sans écraser ce qui attend d'être envoyé.
4. **Partages** : relus, puis ce qui n'est plus accessible est retiré de l'appareil.
5. **Modules** : `afterSync()` de chacun.

Une ligne effacée pour de bon ailleurs ne se voit pas par le curseur : une relecture complète a lieu au moins une fois par heure. Une panne réseau arrête le cycle sans rien perdre.

### Sur l'appareil

- `localStorage` : `sc.v1` (tout l'état), `sc.v1.events` (événements de Calendrier).
- Au démarrage, le cache s'affiche d'abord. L'écran de connexion n'apparaît que si la session est vraiment invalide, jamais sur une erreur réseau.
- Pas de photo hors ligne : l'envoi demande le réseau.

### Service worker (`sw.js`)

Tous les fichiers de l'app viennent du cache de la version, d'un seul bloc. C'est le changement de `sw.js` qui déclenche la mise à jour ; l'app se recharge ensuite, sauf pendant une saisie ou une séance en direct. Il ne s'enregistre qu'en HTTPS : rien à vider en local.

Les images de `decor/` ont leur propre cache (`DECOR`), rempli au premier affichage et gardé d'une version à l'autre : changer son nom quand une image change.

## 6. Modules

Chaque module est un dossier `js/modules/<id>/`, déclaré par `registerModule({…})` dans son `index.js`. On les active et on les ordonne dans Réglages > Modules (pref `modules`).

### 6.1 Organisation (`gtd`)

Capture, tri, actions, projets, journée et revues.

- **Vues** : `inbox`, `clarify`, `today` (accueil), `actions` (« À faire »), `dated`, `waiting`, `someday`, `loose` (sans projet), `projects`, `project`, `evening`, `review`, `recap`, `logbook`.
- **Fichiers** : `model.js` (sélecteurs, répétitions, chrono, travail sur projet), `home.js` (accueil et listes), `look.js` (couleur et icône d'un projet), `views.js` (revues, récap, tous les projets), `rows.js` (lignes), `sheets.js` (fiches), `trier.js` (page Trier et sa suite), `actions.js` (clics), `project.js` (page d'un projet et ses menus), `frise.js` (sections et entrées du journal), `history.js` (historique d'un projet).
- **Accueil « mosaïque »** (`home.js`) : pas d'onglets, tout s'ouvre depuis `today`. La journée, les compteurs, une tuile par projet, avec des pastilles pour n'afficher qu'un thème (le domaine du projet, `themeOf`). `page()` met en forme toute liste ou page de projet.
- **Deux colonnes** à partir de 1100 px (`isWide`) : la journée reste à gauche, ce qu'on ouvre remplace la colonne de droite. On redessine seulement quand la largeur change de camp.
- **Listes** (`LISTS`, `openTasks`) : une action ouverte est dans la journée, « À faire » (sans date), « Datées », « En attente » (avec ce que j'ai confié) ou « Un jour ». « À regarder » (`inbox`) réunit l'Inbox et les actions qu'on vient de me confier.
- **Soleil** (`sun`) : met l'action dans la journée affichée (`S.ui.day`, aujourd'hui ou le jour qu'on prépare). L'annulation remet aussi `meta`, pour ne pas compter un report.
- **Changer de jour** (`weekNav`) : la semaine de `S.ui.day`, en haut de la carte ; « Aujourd'hui » n'apparaît que sur un autre jour.
- **Couleur et icône d’un projet** (`look.js`) : choisies dans sa fiche, dans `meta.color` (numéro de `--cover-N`) et `meta.icon`. Les icônes sont rangées par thèmes dépliants (`THEMES`, thème ouvert dans `S.ui.lookOpen`). Sans choix : couleur tirée de l'identifiant (`projColor`) et dossier. Les autres modules passent par `colorOf` et `iconOf`.
- **Tous les projets** (`projectList`, dans `project.js`, menu ⋯) : une ligne par projet, un bloc par domaine. La prochaine action (`nextOf`) est la première de « À suivre », sinon la plus ancienne.
- **Page d'un projet** (`project.js`) : onglets Actions, Notes et Journal. « Tout » range les actions en blocs : « À suivre » (datées, ou marquées par `meta.next`), sans section, puis un bloc par section. Au-delà de trois sections, des pastilles filtrent : la liste devient simple, sous-sections comprises. Onglet, filtre et blocs dépliés sont dans `S.ui` (`projTab`, `projSec`, `projFold`, `projShut`), par projet.
- **Trier** (`clarify`, dans `trier.js`) : les choix restent dans un brouillon (`S.ui.clar`) ; « Ranger » les applique d'un coup, avec annulation. Projet, section et sous-section se créent sur place (`createPlace`), tout de suite et non au moment de ranger.
- **Noter** (`#/clarify/new`) : « Noter quelque chose » ouvre la même page, vide (`openNew`). L'élément n'est créé qu'à « Ranger » ou « Trier plus tard ». Dans un projet, le bouton garde son menu et la feuille `openCapture`.
- **La suite** : une action ou une note rangée ouvre sa fiche complète (`openNext`), par `SH.flow`. Le bouton « Suivant » doit rester à la place exacte de « Ranger » (toucher deux fois passe au suivant) : pas d'animation, et `.next-foot` suit la hauteur de `.clar-foot`. « Retour » rouvre Trier avec ce qui a été réglé.
- **D'une action à une note** : la fiche d'une note n'a pas le choix « Action » ; `SH.back` y pose « Revenir à l'action » tant que la fiche reste ouverte.
- **Fiche d'une action** (`taskEditor`) : titre, résumé, quatre onglets (`SH.tab` : `quand`, `ranger`, `faire`, `autour`) et deux boutons fixes en bas. Le module place lui-même « Supprimer » (`ownTrash`).
- **Pastilles** : `ef()` pour un réglage, `pickChip()` (`util.js`) pour poser une pastille sur un vrai champ date, heure ou liste. À la sortie d'un sélecteur seulement, on redessine sur iOS.
- **Répétition** : terminer une tâche répétée crée la suivante (`spawnNext`), jamais dans le passé. Elle reste cachée des listes si sa date est à plus de 7 jours (`hiddenRepeat`).
- **Reports** : repousser une date échue augmente `meta.postponed` (dans `patch`) ; fond ocre dès 2, rouge dès 4.
- **Chrono** : `spent_sec` cumule, `timer_started_at` marque le départ. Un seul chrono à la fois.
- **Travail sur un projet** (`work`) : créneau d'Agenda rattaché au projet, qui ne compte pas comme une action.

### 6.2 Agenda (`agenda`)

Jour et semaine en grille horaire, mois en points de couleur avec la journée en liste. Un élément d'un projet est un bloc plein à la couleur du projet, avec son icône (`inProj`). **Ne possède aucun `kind`** : il montre tout élément daté et écrit par `setField()`. Les événements de Calendrier restent à part, dans la table `events`.

- **Vues** : `agenda` (jour), `week` (7, 5 ou 3 jours selon la largeur), `month`, `icloud` (connexion, ouverte depuis les Réglages).
- **Grand écran** (1280 px et plus, `isWide()`) : page fixe. Les heures des réglages remplissent la hauteur (`fitScale()` recalcule `PX_MIN`), le mois montre le nom des événements (`bigMonth()`), et chaque colonne défile seule ; `data-keepy` garde sa position d'un rendu à l'autre. Les hauteurs fixes sont écrites à la fois dans `views.js` et `styles.css`.
- **Fichiers** : `views.js` (grille, mois, cadre), `panel.js` (colonne « À placer » : tiroirs par projet, recherche, filtre, tri), `sheets.js` (calendriers affichés, aperçu, création et modification), `dnd.js` (glisser et redimensionner, tâches et événements), `apple.js` (événements, couleurs, anciens abonnements), `icloud.js` (compte iCloud, appels à la fonction `brain`).
- **Préférences** : `agHide` (calendriers masqués, `brain` pour les éléments de l'app ; le widget les masque aussi, sauf `brain`), `agCal` (où va un nouvel événement), `agApple` (tout afficher ou non), `agSort` (tri de « À placer »).
- **Glisser** : dans la grille, un jour et une heure. Sur un élément `data-drop` (bande « jour », bloc du jour), le jour sans heure ; avec `data-keep` (mois, mini-mois), l'heure existante est gardée. Dans « À placer », la date et l'heure sont retirées.
- **Écrire un événement** : `writeEvent()` ou `moveEvent()`. iCloud d'abord, puis la table est relue : les identifiants changent, `findAgain()` retrouve l'événement. Il faut du réseau.

### 6.3 Notes (`notes`)

Notes Markdown, signets, éléments épinglés.

- **Vues** : `notes`, `bookmarks`, `pinned`.
- **Fichiers** : `editor.js`, `views.js`, `live.js` (mise en forme pendant la saisie : calque coloré sous un champ transparent), `wiki.js` (saisie des `[[liens]]`), `groups.js` (groupes), `plan.js` (vue « Plan »), `map.js` (cartes de points, phrases des liens, aperçu).
- **Grand écran** (1100 px et plus, `isWide()`) : liste à gauche, note ou signet ouvert à droite (`dock`, chapitre 3), bouton d'ajout dans l'en-tête.
- **Lecture d'abord** : une note s'ouvre mise en forme, ses liens se touchent. « Modifier » passe `SH.tab` à `edit` (texte brut, classement), « OK » le remet à `read`. Une note vide s'ouvre en écriture.
- **Retour** : `openEditor()` empile la fiche quittée dans `SH.trail` ; `trailBack()` donne le bouton, `goBack()` y revient. Vidé à la fermeture.
- **Groupes** (`groupOf`) : une note est dans un seul groupe, sans schéma : `meta.group` (livre ou projet choisi à la main, `-` pour aucun), sinon `meta.folder` (chemin, il existe tant qu'une note est dedans), sinon le livre lié, sinon le projet. Ranger ne pose jamais de lien : un lien vers un élément partagé montrerait la note aux invités.
- **Plan et Carte** (`S.ui.noteView`) : l'arbre et les points sont calculés à partir des liens (`allEdges`). Les notes sans groupe sont dans « À ranger », avec un groupe conseillé (`guessGroup`).
- **Liens d'une note** : « Phrases » ou « Carte », cette dernière étendue d'un pas (`S.ui.noteFar`). Toucher un point montre un aperçu (`#peek`) ; sur grand écran il ouvre la note.
- **Carte sur grand écran** : les groupes sont côte à côte et la note passe en colonne étroite (`--dock-list` quand `.np-map` est affichée).

### 6.4 Sport (`sport`, éteint par défaut)

Préparer, placer, faire en direct et suivre ses séances.

- **Vues** : `sport` (semaine), `sport-tpl` (modèles), `sport-hist` (historique), `sport-live` (séance en direct).
- **Fichiers** : `model.js` (contenu, estimations, export texte), `editor.js`, `views.js`, `live.js` (chrono, repos), `programs.js` (semaines types), `stats.js`, `exercises.js`, `import.js` et `fit.js` (montre).
- **Contenu** : des blocs pour l'endurance, des exercices pour le renfo et la mobilité.
- **Prévu et fait sont deux éléments** : finir un `workout` crée un `workout_log` figé (`logWorkout`), à l'identifiant calculé (`logIdOf`) pour éviter les doublons entre appareils. L'historique ne lit que les `workout_log`.
- **Import COROS** : fichiers FIT, TCX ou GPX, lus sur l'appareil ou déposés par le raccourci. Deux départs à 2 minutes ou moins = même activité. Une séance prévue ou notée à la main le même jour est complétée.

### 6.5 Courses (`courses`, éteint par défaut)

Recettes → panier → semaine et liste de courses.

- **Vues** : `recettes`, `panier`, `semaine`, `courses` (liste), `foyer`.
- **Fichiers** : `model.js` (saisons, ingrédients, quantités, rayons), `views.js`, `editor.js`, `panier.js`, `semaine.js`, `shop.js` (ajout à la liste), `foyer.js`, `starters.js` (recettes de départ, plus utilisées).
- **Foyer** : recettes, produits et plats y sont rangés (`inFoyer()`), donc un seul partage ouvre tout.
- **Fusion** : `productKey()` reconnaît un même produit (singulier), `addQty()` additionne en convertissant g/kg et ml/cl/l.
- **Rayon** : deviné par `guessAisle()`, sauf choix de l'utilisateur dans `rcAisles`.
- **Propre à chaque compte** (prefs) : `rcBasket` (panier), `rcHave` (placard), `rcAisles` (rayons). **Partagé** : recettes, semaine, liste.

### 6.6 Bibliothèque (`library`, éteint par défaut)

Livres à lire, en cours, lus. Vue `library` ; fichiers `model.js`, `views.js`, `editor.js` (fiche en deux onglets), `notes.js` (carte des idées), `graph.js` (son placement : les traits passent entre les étages, jamais sur une note), `free.js` (carte rangée à la main : positions et tracé qui contourne les notes), `drag.js` (déplacer une note). « En cours » est `meta.reading` et non un statut, pour ne pas remplir les listes d'Organisation.

Les notes d'un livre sont les notes et signets liés à lui. La carte montre tous leurs liens (`allEdges`) : « Cite », « Liée à » ou un type choisi. Le type est dans `meta.rels` de la note qui dépend de l'autre : `{ id: type }`, type `example`, `develops`, `opposes` ou `follows`. Il se choisit depuis cette carte ou depuis la liste des liens d'une note.

Positions choisies à la main : `meta.map` du livre, `{ id de la note: [centre x, haut y] }`. Absent ou `null` : rangement automatique. Une note sans position est placée à un endroit libre.

## 7. Comptes, partage et droits

### Comptes

Inscriptions fermées. Le premier compte créé est administrateur (`profiles.is_admin`) et ajoute les autres (route `add-user`).

### Règles du partage

Un partage est une ligne de `shares` : élément, propriétaire, invité, droit `edit` ou `view`. Il s'étend par :

- le **rangement** : tout ce qui est rangé dans l'élément, à toutes les profondeurs. Ce qu'un invité y range appartient aussi au propriétaire ;
- les **liens directs** : un seul saut, « modifier » au plus. Un lien posé depuis l'élément d'un autre propriétaire n'ouvre rien. Les `[[ ]]` ne partagent rien.

Ranger dans un parent demande le droit de le modifier. **Personne ne gagne un droit durable** en créant, rangeant ou liant (trigger `guard_item`) :

- créer au nom d'un autre : seulement dans un élément de cet autre, modifiable par soi (ou compte agent) ;
- l'élément d'un autre reste dans les éléments de son propriétaire, sinon l'invité garderait l'accès après la fin du partage ;
- un lien ajouté sans droit est retiré sans bloquer le reste. Dans l'app, lier l'élément d'un autre à une de ses notes pose le lien de son côté, après confirmation : sa note devient visible.

Ces contrôles ne portent que sur ce qui change : l'app envoie des « création ou mise à jour », et une règle d'insertion plus stricte bloquerait les modifications ordinaires.

Ne se partagent pas seuls : `recipe`, `shop_item`, `week_dish` (par le foyer), `section`, `plog` (par leur projet).

**Les mêmes règles sont écrites deux fois, à garder en phase** : `row_role`, `tree_role`, `parent_ok`, `guard_item` dans `schema.sql`, et `roleOf`, `canPlace`, `link` dans `store.js`.

### Chez l'invité

Les éléments reçus ont leur place à part : Notes « Partagées », sections « Partagés avec moi ». Dans son Agenda et Aujourd'hui, seulement ce qui lui est partagé directement ou confié (`forMe`).

### Confier une action

Seul le propriétaire confie (`openAssign`). `meta.assignee` = la personne ; `meta.assign_share` = le partage a été créé pour l'occasion, donc retiré si l'action est reprise.

- **Chez la personne** : dans l'Agenda si l'action est datée ; sinon dans « À regarder » jusqu'à « Vu » (pref `assignSeen`), puis dans « À faire ».
- **Chez le propriétaire** : « En attente », sous « Confiées ».
- **Avis** : le trigger `queue_notice` remplit `notices` quand l'action est confiée, ou terminée par quelqu'un d'autre ; `brain/reminders` les envoie.

- **Répétée** : si l'élément est partagé directement ou appartient à un autre, l'app pose les dates suivantes dans `meta.next` et c'est le trigger `spawn_next` qui crée la suite chez le propriétaire, avec les mêmes partages. `meta.from` garde l'origine ; rouvrir l'élément met la suite à la corbeille.

### Nouveau partage et rappels partagés

- Le trigger `queue_share_notice` remplit `notices` au partage d'un projet ou d'une note.
- Chez l'invité, « Nouveau » sur la tuile du projet ou la note, en tête de liste, jusqu'à la première ouverture (pref `shareSeen`, `isNewShare`). Les nouvelles notes comptent sur Notes (`alert`, `badge`) et sont en tête. Une action partagée sans être confiée attend dans « À regarder » jusqu'à « Vu » (`unseenShared`).
- Rappel (`remind_audience`) : action confiée, la personne seule (en rouge chez elle) ; action partagée, tous ceux qui y ont accès ; sinon le propriétaire.

### Compte agent

Un compte à part pour Claude. Désigné dans `agent_grants` (par le SQL Editor seulement), il lit et modifie tous les éléments du propriétaire ; dans l'app, ils comptent comme les siens (`S.grants`, `isMine`). Il ne peut ni supprimer pour de bon, ni toucher aux réglages, clés ou abonnements. Utilisation : [AGENTS.md](AGENTS.md), « Compte agent ».

## 8. Serveur Supabase

### Tables

| Table | Contenu |
|---|---|
| `items`, `prefs` | éléments, préférences (une ligne par compte) |
| `profiles`, `shares`, `agent_grants` | comptes, partages, compte agent |
| `capture_tokens`, `calendar_tokens` | clés des raccourcis et du widget, liens d'abonnement |
| `events` | copie des événements de Calendrier |
| `icloud_accounts` | compte iCloud, mot de passe d'app chiffré, liste des calendriers ; aucune règle RLS |
| `activity_inbox` | fichiers de la montre en attente d'import |
| `push_subscriptions`, `push_config`, `notices` | appareils abonnés, clés d'envoi, avis à envoyer |
| `item_events` | historique des projets, rempli par trigger |

Photos : bucket privé `captures`, dans `<compte>/` (app) ou `inbox/<clé>/` (raccourcis).

### Fonctions SQL

| Fonction | Appelée par |
|---|---|
| `capture`, `capture_activity`, `sync_events` | raccourcis (clé d'accès) |
| `widget_today` | widget (clé d'accès) |
| `calendar_feed` | flux Calendrier (jeton) |
| `share_item` | app : partager |
| `remind_audience` | fonction `brain` : qui reçoit un rappel |
| `brain_status`, `brain_setup` | app : Réglages > Installation |
| `row_role`, `tree_role`, `item_role`, `parent_ok`, `holds` | règles d'accès et contrôle de `items` |

### Triggers de `items`

Fixer `updated_at`, réarmer un rappel déplacé, garder le propriétaire, noter qui a terminé, « toucher » les éléments ouverts par un lien ou un rangement (pour que l'invité les reçoive), écrire l'historique, préparer les avis, contrôler création, rangement et liens (`guard_item`), créer la suite d'un élément répété partagé (`spawn_next`).

### Tâches planifiées (`pg_cron`)

- `brain-reminders`, chaque minute : appelle `brain/reminders`.
- `brain-icloud`, toutes les 15 minutes : appelle `brain/icloud` pour relire les calendriers.
- `brain-purge`, chaque nuit : efface la corbeille de plus de 30 jours.

### Fonction `brain`

Une seule Edge Function, « Verify JWT » désactivé : chaque route vérifie elle-même qui appelle.

| Route | Rôle | Contrôle |
|---|---|---|
| `ping` | fonction en place ? | aucun |
| `calendrier?token=` | flux ICS | jeton |
| `icloud` | calendriers iCloud (CalDAV) : `connect`, `status`, `sync`, `create`, `update`, `delete`, `disconnect` ; `cron` | compte connecté, ou secret du cron |
| `reminders` | rappels, fins de créneau, avis ; ou essai | secret du cron, ou compte connecté |
| `add-user` | créer un compte | administrateur |

## 9. Autour de l'app

- **Raccourcis iOS** : Capturer, Capturer photo, Importer séance. « Installer » copie la clé et ouvre le fichier dans Safari (`x-safari-https:`) : dans l'app installée, il prendrait la place de Brain, sans retour. La capture est gardée sur l'iPhone puis envoyée ; sans réseau, elle repart à la capture suivante. La clé d'accès est demandée à l'installation, jamais dans les fichiers.
- **Widget Scriptable** : lit `widget_today`. Ses réglages sont dans la préférence `widget` : `cals` (calendriers montrés à part, même forme que `calId()` ; leur couleur vient de `icloud_accounts`) et `label` ; `cal` est l'ancien réglage à un seul calendrier. Un toucher ouvre Brain dans Safari : iOS ne permet pas d'ouvrir une app web. La dernière réponse est gardée sur l'iPhone et sert quand l'appel échoue ; la clé n'est jamais effacée sur un refus. Essais et aperçu : `node scripts/test-widget.mjs [apercu.html]`. Son code se copie depuis Réglages > iPhone, avec la clé nommée « Widget » : le changer ici ne met pas à jour celui de l'iPhone.
- **Calendrier Apple** : Calendrier vers Brain par iCloud (CalDAV), en lecture et en écriture ; sans connexion, l'ancien raccourci « Agenda Apple » remplit encore `events` en lecture seule. Brain vers Calendrier : les abonnements ICS existants marchent jusqu'à leur révocation, l'app n'en crée plus. Un événement avec des invités ne se modifie pas depuis Brain, et l'heure d'une série entière non plus. Essais sans réseau : `node scripts/test-icloud.mjs`.
- **Notifications** : Web Push sans service tiers. Il faut l'app installée sur l'écran d'accueil. Un toucher ouvre `#/open/<id>`.
- **Fond d'écran** : `seriousness()` note la semaine de 0 à 100 (tâches, échéances, sport) ; le décor change avec la note (« Ciel du bivouac » est un simple dégradé, plus profond en mode sombre). Prefs `scene` (`anim`, `still`, `off`) et `decor`. L'animation est volontairement lente (`FRAME_MS`) et se met en pause après 8 s sans activité (`IDLE_MS`) : à 30 images par seconde en continu, elle occupait la moitié d'un cœur du Mac.
- **Sauvegarde** : `scripts/sauvegarde.py`, lancé chaque heure par launchd sur le Mac, fait une copie par jour (`pg_dump` par le relais de Supabase, photos, image AES-256). Il s'exécute depuis une copie dans `~/Library/Application Support/Brain-sauvegarde`, pour ne pas dépendre de la branche en cours. macOS lui interdit de lister iCloud Drive et de toucher aux fichiers créés par une autre app : il tient sa liste dans `copies.txt`. Une table ajoutée dans `public` est copiée d'office ; une nouvelle zone de stockage, non.

## 10. Sécurité

- Chaque table a ses règles d'accès (RLS) : c'est la base qui protège les données, pas l'app.
- Le mot de passe d'app iCloud est chiffré (AES-GCM) avec une clé tirée de `service_role`, absente de la base ; il ne part que vers `*.icloud.com`. Changer `service_role` oblige à reconnecter iCloud.
- La clé `service_role` n'existe que dans la fonction `brain`. `config.js` et `widget/Brain.js` ne contiennent que la clé publique.
- Sans compte (`anon`), seules les fonctions derrière une clé ou un jeton sont ouvertes : `capture`, `capture_activity`, `sync_events`, `widget_today`, `calendar_feed`, `capture_token_valid`, plus le dépôt de fichiers dans `inbox/<clé>/`. Ne pas élargir.
- Un texte ou un lien peut venir d'un autre compte : `md()` ne relit jamais le HTML qu'elle fabrique, et une adresse passe par `webUrl()` ou `urlCard()` (http et https seulement).
- Seconde barrière : la règle `Content-Security-Policy` d'`index.html`. Pas de code dans la page (`onclick=`, `<script>` sans fichier) ; une nouvelle adresse externe s'y ajoute.
- `is_admin` et `agent_grants` ne s'accordent que dans le SQL Editor.
- Les accès de la sauvegarde sont dans le trousseau du Mac, jamais dans un fichier ni un argument de commande. Une restauration sur le vrai projet est refusée par le script.
- Risques connus : README, partie 10.

## 11. Recettes

### Ajouter un module

1. Créer `js/modules/<id>/index.js` avec `registerModule({…})`. Modèle le plus simple : `library`.
2. L'importer dans `js/main.js`.
3. Ajouter chaque fichier à `SHELL` dans `sw.js`.
4. L'ajouter ici (chapitres 4 et 6) et dans la liste de CLAUDE.md.

Ses `kind` ne demandent aucun changement de base ; leur contenu propre va dans `meta`.

### Ajouter une colonne à `items`

À éviter si `meta` suffit. Sinon, toutes ces étapes :

1. `schema.sql` : dans `create table` **et** en `add column if not exists`.
2. Même numéro augmenté dans `brain_status()` (`schema.sql`) et `SCHEMA_VERSION` (`js/core/config.js`) : l'app signale alors elle-même une base en retard.
3. `ITEM_DEFAULTS` dans `state.js`, et `TEXT_FIELDS` ou `NULLABLE` si besoin.
4. L'utilisateur recolle `schema.sql` dans le SQL Editor.

### Ajouter une table

`enable row level security`, une règle `user_id = auth.uid()`, et les droits de ses fonctions dans la section 11 de `schema.sql`.

### Changer une règle de partage

Modifier `row_role` / `tree_role` **et** `roleOf`, puis lancer `python3 scripts/test-partage.py`.
