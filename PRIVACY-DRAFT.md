# BOT INVASION — Confidentialité et cadre juridique (PROJET pour la bêta publique)

> **Projet, non validé juridiquement.** Rédigé à partir d'un audit du code (v0.4.1). Les points marqués ⚖️ doivent être validés par un juriste (RGPD / ePrivacy / droit belge) avant une ouverture large.

## 1. Audit des données réellement traitées

| Donnée | Où | Finalité | Durée | Qualification |
|---|---|---|---|---|
| **Adresse IP** | Mémoire du serveur de jeu uniquement (compteurs anti-abus par IP) | Limiter connexions, créations de salles et envois de statistiques par IP | Effacée à la déconnexion / sous 1 min ; **jamais écrite dans les journaux ni dans les statistiques** (vérifié par test) | Donnée personnelle, traitement transitoire. ⚖️ L'hébergeur (Railway) peut journaliser les IP à son niveau : durée à vérifier dans son contrat. |
| **Jeton de reconnexion** | `sessionStorage` du navigateur + mémoire serveur | Reprendre sa place après une coupure réseau | Fermeture de l'onglet ; serveur : ≤ 10 min après le départ | Identifiant technique strictement nécessaire (pas de consentement requis). |
| **Pseudo de joueur** | Navigateur (profil local) ; envoyé au serveur pendant une partie en ligne | Afficher les noms aux autres joueurs de la salle | Mémoire du serveur jusqu'à la fermeture de la salle (≈ 1 min après la fin) ; **non journalisé** | Donnée choisie par le joueur, éventuellement identifiante s'il met son vrai nom. |
| **Identifiant de statistiques** (`botinvasion.iid`, aléatoire) | `localStorage`, **seulement après acceptation** | Mesurer retours, parties, partages | Jusqu'au retrait du consentement (supprimé alors) | **Pseudonyme, pas anonyme** : il permet de reconnaître le même navigateur. Stocké sur l'appareil pour des statistiques → **consentement requis** (ePrivacy, art. 5.3 ; loi belge du 13 juin 2005). |
| **Événements de jeu** (nom d'événement, heure serveur, identifiant ci-dessus, identifiant de session aléatoire, petites propriétés : mode, rang, armée, canal de partage…) | Serveur : agrégats en mémoire + fichier JSONL optionnel | Statistiques produit | **90 jours** (purge automatique au démarrage, configurable `ANALYTICS_RETENTION_DAYS`) ; plafond de taille | Pseudonymes. Pas de nom, pas d'IP, pas d'empreinte d'appareil, pas de géolocalisation. |
| **Profil local** (pseudo, XP, réglages, record du défi du jour, état de l'AI Lab, choix de consentement) | `localStorage` uniquement | Fonctionnement du jeu demandé par le joueur | Jusqu'à effacement des données du navigateur | Jamais envoyé, sauf le pseudo en ligne. |
| **Journal de replay** (entrées de jeu + pseudos de la partie) | Mémoire serveur, envoyé aux seuls joueurs de la salle | Générer les « meilleurs moments » | Jusqu'à fermeture de la salle | — |
| **Clips vidéo** | Générés sur l'appareil du joueur | Partage volontaire | Le serveur ne les reçoit jamais | Contiennent les pseudos visibles en jeu : le joueur décide de les partager. |
| **Journaux serveur** | Sortie standard (plateforme d'hébergement) | Exploitation, erreurs | Selon l'hébergeur ⚖️ | Codes de salle et erreurs uniquement ; pas de pseudo ni d'IP (vérifié dans le code). |

Pas de cookie. Pas de publicité. Pas d'achat. Pas de compte. Pas de service tiers d'analyse.

## 2. Consentement
- Bandeau à la première visite (servie par le serveur de jeu) : **Accepter / Refuser**, aussi visibles l'un que l'autre, lien vers la politique.
- Avant le choix : rien n'est stocké ni envoyé (événements gardés en mémoire seulement, envoyés si le joueur accepte, effacés s'il refuse).
- Retrait à tout moment dans Réglages → « Statistiques de jeu » (supprime l'identifiant).
- ⚖️ Mineurs : en Belgique, l'âge du consentement numérique est de 13 ans. Un jeu de ce type attirera des mineurs : faut-il un mécanisme de vérification d'âge ou désactiver les statistiques par défaut pour tous (déjà le cas : opt-in) ?

## 3. Rôles et transferts
- Responsable du traitement : **[NOM / RAISON SOCIALE — À COMPLÉTER]**, [adresse], [e-mail de contact].
- Sous-traitant d'hébergement : Railway Corporation (société américaine). Région de déploiement : UE Ouest, Amsterdam (`europe-west4-drams3a`). ⚖️ Vérifier l'accord de traitement des données (DPA) et le mécanisme de transfert (clauses contractuelles types / Data Privacy Framework).
- Base légale : exécution du service demandé (jeu, salles, reconnexion) ; consentement (statistiques) ; intérêt légitime (sécurité, anti-abus, IP en mémoire). ⚖️

## 4. Droits
Accès, rectification, effacement, opposition, retrait du consentement, plainte auprès de l'Autorité de protection des données (Belgique). Comme aucune donnée n'est liée à une identité, l'exercice des droits passe par l'identifiant affiché… ⚖️ prévoir une procédure (ex. : afficher l'identifiant de statistiques dans les Réglages pour une demande d'effacement).

## 5. Questions à valider par un juriste ⚖️
1. Rédaction définitive de la politique et des conditions, identité du responsable, mentions légales.
2. Durée de rétention des statistiques (90 j proposés) et des journaux de l'hébergeur.
3. Transfert vers un hébergeur américain : DPA, région, clauses.
4. Mineurs (< 13 ans) et consentement.
5. Pseudos offensants : obligations de modération / signalement pour un service public.
6. Partage de clips contenant les pseudos d'autres joueurs.
7. Nom « BOT INVASION » : recherche d'antériorité de marque.

Les pages publiques correspondantes sont servies par le jeu : `/privacy.html` et `/terms.html` (projets, FR/EN). Conditions d'utilisation : voir [TERMS-DRAFT.md](TERMS-DRAFT.md).
