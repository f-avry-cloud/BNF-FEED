# Presse BnF

Progressive Web App minimaliste qui agrège les flux RSS publics de la presse française et ouvre chaque article **via le portail de la BnF** : directement au travers du proxy EZproxy, ou dans **Europresse**. Avec le script compagnon facultatif, la recherche du titre est lancée et l'article ouvert automatiquement.

- Next.js 16 (App Router), TypeScript, Tailwind CSS 4, `rss-parser`, `lucide-react`
- Aucune base de données, aucune variable d'environnement, aucune API d'IA
- Configuration stockée dans le `localStorage` du navigateur, avec export et import JSON
- Installable sur ordinateur (Chrome, Edge), iPhone et iPad (Chrome ou Safari) et Android

## Principe et cadre d'utilisation

Le serveur de l'application **n'interroge jamais Europresse et ne contourne aucune authentification**.

1. Le serveur récupère uniquement des **flux RSS publics** (`POST /api/feeds`).
2. Pour lire un article, le navigateur de l'utilisateur est redirigé vers les **adresses officielles du proxy de la BnF** (`bnf.idm.oclc.org`). L'accès repose sur la session ouverte par l'utilisateur avec sa propre carte de lecteur. L'application ne demande et ne stocke aucun identifiant.
3. Facultatif : le **script compagnon**, installé par l'utilisateur dans son navigateur, remplit la recherche d'Europresse et ouvre l'article, dans ce navigateur et avec cette session uniquement (voir [Ouverture automatique](#ouverture-automatique-dans-europresse)).

Deux modes d'accès, réglables pour chaque journal :

| Mode | Journaux par défaut | Effet du bouton principal |
| --- | --- | --- |
| `ezproxy_direct` (« Lire via BnF ») | Mediapart, Arrêt sur images | Ouvre `https://bnf.idm.oclc.org/login?url=<adresse de l'article>` dans un nouvel onglet (adresse telle quelle : encodée après `url=`, EZproxy ne la reconnaît pas et affiche sa page « Database Menu » ; un préfixe en `qurl=` reçoit l'adresse encodée). Mediapart, avec le script compagnon (1.7.0 ou plus) : passage d'abord par sa page d'entrée de la BnF (`login?url=https://www.mediapart.fr/licence`), puis ouverture de l'article |
| `europresse` (« Ouvrir dans Europresse ») | Le Monde, Les Échos, Le Figaro, Libération, La Croix, L'Opinion, Le Parisien, Courrier international, Ouest-France, Le Télégramme, Le Temps, Le Soir, Le Devoir, The Daily Telegraph, L'Équipe | Copie le titre nettoyé dans le presse-papiers, marque l'article comme lu et ouvre Europresse au travers du proxy de la BnF (`https://nouveau-europresse-com.bnf.idm.oclc.org/Search/Reading`). Sans script compagnon, affiche « Titre copié : collez-le dans la recherche Europresse » ; avec, la recherche et l'ouverture de l'article sont automatiques |

Le titre copié est nettoyé pour maximiser les résultats dans Europresse : suppression des suffixes de média (` - Le Monde`, ` | Les Échos`…), des rubriques en tête (`VIDÉO.`, `INFO LE FIGARO -`…), des guillemets et des espaces superflus.

## Lancer en local

Prérequis : **Node.js 22**.

```bash
npm install
npm run dev
```

Ouvrez <http://localhost:3000>.

Le Service Worker n'est enregistré qu'en production. Pour tester l'installation de la PWA en local :

```bash
npm run build
npm start
```

Autres commandes :

| Commande | Rôle |
| --- | --- |
| `npm run lint` | ESLint |
| `npm run typecheck` | Vérification TypeScript |
| `npm run icons` | Régénère les icônes (`public/icons/`, `app/favicon.ico`) |

## Déployer sur Vercel

Aucune variable d'environnement n'est nécessaire.

**Depuis le tableau de bord**

1. Poussez le dépôt sur GitHub, GitLab ou Bitbucket.
2. Sur [vercel.com/new](https://vercel.com/new), importez le dépôt. Le framework Next.js est détecté automatiquement.
3. Cliquez sur **Deploy**.

**En ligne de commande**

```bash
npx vercel          # déploiement de prévisualisation
npx vercel --prod   # déploiement en production
```

L'application doit être servie en **HTTPS**, condition nécessaire à l'installation de la PWA et à la copie dans le presse-papiers. C'est le cas par défaut sur Vercel.

> Le cache des flux est conservé en mémoire, instance par instance. Sur une plateforme serverless, une instance qui vient de démarrer récupère donc à nouveau les flux.

## Installer la PWA

Presse BnF fonctionne aussi comme un simple site, dans un onglet de n'importe quel navigateur récent. L'installation ajoute seulement une icône et un affichage plein écran.

> **Session BnF.** Les articles s'ouvrent dans un navigateur, qui doit avoir une session BnF ouverte. Connectez-vous au portail de la BnF dans le navigateur qui ouvre les liens : celui de l'onglet ou, pour une application installée sur iPhone, celui que choisit iOS. En cas de doute, connectez-vous une fois au portail dans Chrome et une fois dans Safari.

### Ordinateur (Chrome ou Edge)

1. Ouvrez l'adresse de l'application.
2. Cliquez sur l'icône **Installer** à droite de la barre d'adresse, ou passez par le menu **⋮**, puis la commande d'installation de l'application.
3. Confirmez. Presse BnF apparaît alors parmi vos applications et s'ouvre dans sa propre fenêtre.

Les articles s'ouvrent dans des onglets de Chrome, avec la session BnF que vous y avez déjà.

### iPhone ou iPad avec Chrome (iOS 16.4 ou plus récent)

1. Ouvrez l'adresse de l'application dans **Chrome**.
2. Touchez le bouton **Partager** (dans la barre d'adresse ou dans le menu **⋯**).
3. Choisissez **Sur l'écran d'accueil**, puis **Ajouter**.

L'ouverture automatique des articles Europresse n'est pas possible dans Chrome sur iPhone, qui n'accepte pas les extensions : utilisez Safari (voir [Ouverture automatique](#ouverture-automatique-dans-europresse)).

### iPhone ou iPad avec Safari

1. Ouvrez l'adresse de l'application dans **Safari**.
2. Touchez le bouton **Partager** (carré avec une flèche vers le haut).
3. Choisissez **Sur l'écran d'accueil**, puis **Ajouter**.

### Android (Chrome)

Menu **⋮**, puis **Installer l'application** (ou **Ajouter à l'écran d'accueil**).

## Ouverture automatique dans Europresse

Le script compagnon [`public/presse-bnf-europresse.user.js`](public/presse-bnf-europresse.user.js), servi à l'adresse `/presse-bnf-europresse.user.js`, évite de coller le titre. Après installation, « Ouvrir dans Europresse » ouvre directement l'article.

**Fonctionnement**

1. L'application ajoute à l'adresse Europresse un fragment `#presse-bnf-q=<titre>&presse-bnf-s=<journal>&presse-bnf-u=<adresse de l'article>&presse-bnf-d=<date>`. Un fragment n'est jamais transmis aux serveurs (ni à la BnF, ni à Europresse). Le script note aussi la demande dans son propre stockage, au cas où une page de connexion BnF ferait perdre le fragment. Les demandes expirent après 10 minutes.
2. Sur Europresse, le script remplit le champ de recherche et soumet le formulaire, limité à la période de parution de l'article (3 jours pour un article de moins de 36 h, 7 jours jusqu'à 4 jours, puis 30 jours, 3 mois, 6 mois, 1 an ou 2 ans ; 1 an si la date est inconnue). Les articles anciens au titre voisin sont ainsi écartés. Le moteur d'Europresse exige chacun des mots demandés, et le titre web diffère souvent du titre imprimé : tant qu'il n'y a aucun résultat, le script essaie des recherches de plus en plus larges :
   1. tous les mots du titre, dans les titres (`TIT_HEAD=`) ;
   2. les mots de l'adresse de l'article, dans les titres (méthode d'Ophirofox : le titre d'origine y figure souvent) ;
   3. les 4 mots les plus distinctifs (noms propres d'abord, sans la rubrique placée avant les deux-points), dans les titres ;
   4. les mots principaux du titre, dans le texte (`TEXT=`).
3. Sur les résultats (ceux datés à plus de 3 jours de l'article sont écartés, par sécurité) :
   - un seul résultat : l'article s'ouvre s'il vient du bon journal, s'il a été trouvé par le titre complet ou l'adresse de l'article, ou si son titre est proche ; sinon, un bandeau invite à le vérifier ;
   - plusieurs résultats, dont un seul du journal de l'article : celui-ci s'ouvre ;
   - plusieurs articles de ce journal : le premier s'ouvre s'ils portent le même titre (éditions papier et web), ou celui dont le titre est nettement le plus proche ; sinon, la liste est filtrée sur ce journal, avec un bouton « Afficher tous les résultats » ;
   - aucun article de ce journal parmi plusieurs résultats : rien ne s'ouvre, la liste reste affichée avec un bandeau ;
   - aucun résultat après toutes les recherches : un bandeau « Presse BnF » indique les recherches essayées et, pour un article de moins de 24 h, qu'Europresse l'ajoute souvent avec plusieurs heures de décalage.
4. Sur la page de l'article (`/Document/…`), un **mode lecture** remplace la mise en page d'Europresse, pensée pour un ordinateur : texte à la largeur du téléphone, typographie de lecture, intertitres et citations conservés, espaces insécables à la française, journal, date, auteur et temps de lecture en tête. Boutons *A−* / *A+* pour la taille du texte, thème *Clair* / *Sépia* / *Sombre*, barre de progression, barre d'outils escamotée pendant la lecture. *Version d'origine* revient à la page d'Europresse ; un bouton *Mode lecture*, en bas à droite, permet d'y revenir. Ce bouton reste proposé sur toute page d'article dont le texte n'a pas été reconnu d'emblée : il relit la page (textes courts acceptés) ou affiche un bandeau indiquant l'adresse de la page, utile pour adapter le script. Si Europresse affiche l'article dans la page des résultats (aperçu), le mode lecture s'ouvre aussi quand on vient de choisir un résultat, et *‹ Retour* ramène à la liste, à la même position. Ces choix sont mémorisés par le script. Le texte est mis en forme sur place, dans la page : il n'est envoyé nulle part.
5. Si la session Europresse a expiré (`ErrorCode=4000112`), le script passe par l'entrée officielle de la BnF (`https://bnf.idm.oclc.org/login?url=https://nouveau.europresse.com/access/ip/default.aspx?un=D000067U_1`), puis relance la recherche. Sans recherche en cours, il affiche un bandeau *connexion BnF perdue* avec un bouton *Se reconnecter à la BnF*.
6. Sur toutes les pages d'Europresse, un bouton **Presse BnF** en bas à gauche ouvre un menu : *‹ Retour au fil* (l'application), *Se reconnecter à la BnF* (même entrée officielle), et l'adresse complète de la page avec *Copier l'adresse* (Safari sur iPhone n'affiche que le nom du site). En mode lecture, le bouton *Fil* de la barre ramène aussi à l'application.
7. **Mediapart** ne reconnaît l'abonnement de la BnF qu'après un passage, au travers du proxy, par sa page d'entrée `https://www.mediapart.fr/licence` (lien d'accès des bibliothèques) : ouvrir directement un article par le proxy affiche la version réservée aux abonnés. Le bouton *Lire via BnF* ouvre donc cette page d'entrée, avec l'article dans le fragment (`#presse-bnf-a=…`, noté aussi dans le stockage du script pour le cas où la connexion BnF le ferait perdre) ; sur `www-mediapart-fr.bnf.idm.oclc.org`, le script ouvre ensuite l'article au travers du proxy. Le menu *Presse BnF* y propose *Réactiver l'accès Mediapart*, qui repasse par l'entrée puis revient à la page en cours. Il faut un Pass BnF Lecture/Culture ou Recherche.

Le script n'agit que sur une demande venue de l'application : une navigation manuelle dans Europresse n'est pas modifiée. Les repères de page utilisés (`Keywords`, `NativeQuery`, `DateFilter_DateRange`, `resultOperations-count`, `docList-links`) sont ceux de l'extension libre [Ophirofox](https://github.com/lovasoa/ophirofox) ; si Europresse change ses pages, le script s'arrête et affiche un bandeau qui indique la page atteinte et la recherche lancée.

**Installation sur iPhone ou iPad (Safari)**

1. Installez l'application gratuite **Userscripts** depuis l'App Store, ouvrez-la une fois et acceptez le dossier proposé.
2. Dans **Réglages → Apps → Safari → Extensions**, activez Userscripts et autorisez-la sur tous les sites web.
3. Dans Safari, ouvrez `https://presse-bnf.vercel.app/presse-bnf-europresse.user.js` (ou **Réglages → Ouverture automatique → Installer le script**), puis, dans le menu des extensions à gauche de l'adresse, touchez Userscripts et installez le script.
4. Utilisez Presse BnF dans un **onglet Safari**. Les extensions ne fonctionnent ni dans Chrome sur iPhone, ni dans une app ajoutée à l'écran d'accueil.

**Installation sur ordinateur (Chrome ou Edge)**

1. Installez l'extension **Tampermonkey**.
2. Si Chrome le demande, activez **Autoriser les scripts utilisateur** dans les détails de l'extension.
3. Ouvrez l'adresse du script, puis cliquez sur **Installer** dans Tampermonkey.

Le panneau **Réglages → Ouverture automatique** indique si le script est détecté dans le navigateur.

## Utilisation

- **Barre supérieure** : recherche instantanée (insensible aux accents, raccourci `/`), filtres *Tous*, *Non lus* et *Favoris*, sélecteur des journaux défilable, bouton d'actualisation et accès aux **Réglages**.
- **Carte d'article** : journal, heure relative, titre, chapô sur trois lignes au plus, bouton principal BnF/Europresse, lien discret vers l'article original, boutons lu/non lu et favori.
- **Réglages** :
  - activer ou désactiver chaque journal et choisir son mode d'accès ;
  - ajouter un flux RSS ou Atom (mode `Europresse` ou `Accès direct EZproxy`) ;
  - personnaliser l'adresse du portail Europresse et le préfixe EZproxy ;
  - *Se reconnecter à la BnF* : ouvre l'entrée officielle de la BnF vers Europresse après une déconnexion ;
  - *Activer l'accès Mediapart* : ouvre la page d'entrée Mediapart de la BnF (à faire une fois par session sans script compagnon) ;
  - *Articles récents* : masquer les articles Europresse publiés depuis moins de 6, 12 ou 24 heures (aucun par défaut), car ils n'y sont souvent pas encore ;
  - *Tout marquer comme lu* ;
  - *Exporter la configuration (JSON)* et *Importer une configuration*.

Les favoris conservent une copie de l'article : ils restent disponibles après la disparition de l'article des flux.

## Données stockées dans le navigateur

| Clé `localStorage` | Contenu |
| --- | --- |
| `presse-bnf:config` | Journaux, articles lus, favoris, adresses du portail (exportable) |
| `presse-bnf:articles` | Derniers articles reçus, pour un affichage immédiat au démarrage et hors ligne |

Format du fichier exporté :

```json
{
  "app": "presse-bnf",
  "exportedAt": "2026-12-11T09:00:00.000Z",
  "version": 1,
  "feeds": [{ "id": "le-monde", "name": "Le Monde", "url": "https://www.lemonde.fr/rss/une.xml", "category": "Nationale", "accessType": "europresse", "enabled": true }],
  "europresseUrl": "https://nouveau-europresse-com.bnf.idm.oclc.org/Search/Reading",
  "ezproxyPrefix": "https://bnf.idm.oclc.org/login?url=",
  "readArticles": { "<id>": 1765443600000 },
  "favorites": { "<id>": { "title": "…", "link": "…" } }
}
```

À l'import, le fichier est entièrement validé : les entrées invalides sont ignorées et les journaux par défaut manquants sont rétablis.

## API

### `POST /api/feeds`

```json
{ "urls": ["https://www.lemonde.fr/rss/une.xml"], "force": false }
```

Réponse :

```json
{
  "items": [
    {
      "id": "1x9k2…",
      "title": "…",
      "link": "https://…",
      "description": "Chapô en texte brut",
      "image": "https://…",
      "publishedAt": "2026-12-11T08:12:00.000Z",
      "feedUrl": "https://www.lemonde.fr/rss/une.xml",
      "feedTitle": "Le Monde.fr"
    }
  ],
  "errors": [{ "url": "https://…", "message": "Délai dépassé (8 s)" }],
  "fetchedAt": "2026-12-11T08:15:00.000Z"
}
```

- Les flux sont récupérés **en parallèle**, avec un délai maximal de **8 secondes par flux**. Un flux lent ou en panne n'empêche pas l'affichage des autres.
- Le XML est analysé par `rss-parser` (RSS 0.9x, 1.0, 2.0 et Atom). L'encodage est détecté via l'en-tête HTTP ou le prologue XML, ISO-8859-1 compris.
- Les balises HTML des descriptions sont supprimées et les entités décodées.
- L'image est extraite de `enclosure`, `media:content`, `media:thumbnail` ou, à défaut, de la première balise `<img>`.
- Les paramètres de suivi (`xtor`, `utm_*`…) sont retirés. Les articles sont dédoublonnés par URL, puis triés par date décroissante.
- **Cache mémoire** (Map avec TTL) : 10 minutes par flux, et 2 minutes pour les échecs. Le bouton *Actualiser* envoie `force: true`, ce qui ignore les entrées de plus de 30 secondes. En cas d'échec, une copie de moins de 24 heures est servie en secours.
- **Sécurité** : 50 URLs au plus par requête, http(s) uniquement, flux de 5 Mo au plus, 4 redirections au plus. En production, les adresses locales et privées sont refusées (protection SSRF). En développement, elles sont autorisées pour faciliter les tests avec un flux local.

### `GET /api/health`

Diagnostic : pour chaque journal par défaut, indique si le flux est joignable depuis le serveur, le nombre d'articles et la date du plus récent. Utilise le même cache que `/api/feeds`.

```json
{ "ok": true, "available": 9, "total": 9, "region": "cdg1", "feeds": [{ "id": "le-monde", "ok": true, "items": 16, "error": null }] }
```

`GET /api/health?url=<flux>&url=<flux>` vérifie à la place les flux indiqués (20 au maximum), par exemple pour tester un flux avant de l'ajouter dans les réglages.

## Architecture

```
app/
  layout.tsx              Métadonnées, PWA, balises Apple Web App, thème
  page.tsx                Page d'accueil (rend <FeedReader />)
  globals.css             Palette éditoriale claire et sombre, Tailwind CSS 4
  api/feeds/route.ts      POST /api/feeds
  api/health/route.ts     GET /api/health (état des flux)
  favicon.ico
components/
  FeedReader.tsx          Application principale : filtres, liste, actions
  TopBar.tsx              Barre supérieure fixe
  ArticleCard.tsx         Carte d'article
  SettingsPanel.tsx       Tiroir des réglages (élément <dialog> natif)
  Toast.tsx               Notification temporaire (4 s)
  ServiceWorkerRegistration.tsx
lib/
  default-feeds.ts        Flux par défaut
  bnf-resolver.ts         cleanArticleTitle() et resolveArticleAction()
  server/feed-fetcher.ts  Téléchargement, analyse, cache et dédoublonnage (serveur)
  config.ts               Modèle de configuration, validation, export et import
  config-store.ts         Magasin localStorage (useSyncExternalStore)
  articles-store.ts       Articles reçus et cache local
  companion.ts            Détection du script compagnon
  text.ts, format.ts, clipboard.ts, use-now.ts, types.ts
public/
  presse-bnf-europresse.user.js  Script compagnon (ouverture automatique dans Europresse)
  manifest.json           Manifeste PWA (display: standalone)
  sw.js                   Service Worker léger
  icons/                  Icônes SVG et PNG (any, maskable, apple-touch-icon)
scripts/
  generate-icons.mjs      Génération des icônes avec sharp
```

## Limites connues

- Certains sites de presse filtrent les requêtes venant d'hébergeurs cloud. Le flux concerné est alors signalé comme « momentanément indisponible ».
- Les flux par défaut ont été choisis parce qu'ils répondent depuis Vercel (région `cdg1`). Le flux « Une » des Échos et le flux général du Télégramme refusent ces requêtes : l'application utilise donc le flux Économie des Échos et le flux Bretagne du Télégramme. Vous pouvez ajouter d'autres rubriques dans les réglages, après les avoir testées avec `/api/health?url=…`.
- Trois journaux passent par un flux Google Actualités limité à leur site (`googleNewsFeed()` dans `lib/default-feeds.ts`), signalé « via Google » dans les réglages : le flux officiel du Parisien ne donne aucune date, et ceux du Soir et du Daily Telegraph refusent les lecteurs RSS hébergés (HTTP 403 et 402). Ce flux ne fournit que le titre, la date et un lien Google ; le serveur retire le nom du journal ajouté au titre et garde les 60 articles les plus récents. El Watan n'a pas pu être ajouté : son site ne répond pas depuis Vercel et Google Actualités ne le référence plus à jour.
- La présence dans Europresse des titres ajoutés en décembre 2026 n'a pas pu être vérifiée d'ici (Europresse n'est accessible qu'avec une session BnF). La Croix, L'Opinion, Le Parisien, Le Temps et Le Soir sont pris en charge par Ophirofox, l'extension partenaire de la BnF ; pour L'Équipe, Le Devoir et The Daily Telegraph, le lien vers l'article original reste disponible sur chaque carte.
- Europresse reprend surtout les éditions imprimées, et le périmètre exact dépend de l'abonnement de la BnF. Un article publié sur le site d'un journal n'y apparaît souvent qu'avec l'édition imprimée suivante (le lendemain matin pour un quotidien du matin), certains titres sont soumis à une barrière mobile de plusieurs jours, et les contenus réservés au web (directs, brèves, exclusivités web) peuvent ne jamais y figurer. Le réglage *Articles récents* et le bandeau du script compagnon aident à s'y retrouver.
- Le serveur de l'application ne transmet aucune requête à Europresse. Sans script compagnon, le titre est copié dans le presse-papiers et il reste à le coller dans la recherche.
- Le script compagnon a été vérifié sur une reproduction des pages d'Europresse, construite avec les repères d'Ophirofox. Le mode lecture cherche le texte avec les repères connus des pages d'article, puis, à défaut, le bloc le plus riche en paragraphes ; un document sans texte (PDF seul) reste affiché tel quel, avec le bouton *Mode lecture*. Les réglages de l'application signalent quand le script installé est antérieur à la version publiée (constante `COMPANION_LATEST_VERSION` de `lib/companion.ts`, à garder égale à `@version` du script). Si une page réelle diffère, le script s'arrête avec un bandeau explicatif : la recherche ou la liste des résultats reste affichée, et le titre est dans le presse-papiers.
- Si Europresse affiche sa propre page de connexion, la session Europresse n'est pas encore ouverte par la BnF : ouvrez une fois Europresse depuis la page des ressources à distance du site de la BnF, puis revenez dans l'application.
- Les adresses du proxy (`bnf.idm.oclc.org`) peuvent évoluer. Elles se modifient dans **Réglages → Portail BnF**.
