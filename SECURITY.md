# SECURITY — revue de sécurité de la bêta publique (v0.4.1)

Signaler une vulnérabilité : **[e-mail de contact à compléter]** (pas d'issue publique).

## Modèle de menace
Jeu gratuit sans compte, sans paiement, sans donnée sensible. Risques principaux : triche via client modifié, saturation du serveur (une seule instance), abus des salles, fuite des statistiques/admin, contenu offensant (pseudos).

## Contrôles en place (testés : `tests/server.test.ts`, `tests/security.test.ts`)
| Risque | Protection | Test |
|---|---|---|
| Client modifié / triche | Serveur **autoritaire** : seuls des intentions (déplacement, visée, 4 boutons) sont acceptées ; dégâts, énergie, portées, ligne de vue, recharges, propriété des robots, score sont calculés par la simulation serveur. Entrées bornées et quantifiées. | ✅ |
| Messages invalides | Validation stricte de chaque message (types, bornes, formats ; pseudo assaini) ; 25 violations → déconnexion | ✅ |
| Messages trop gros | Trame WebSocket ≤ 1 Ko (fermeture 1009) ; beacon statistiques ≤ 16 Ko (413) | ✅ |
| Inondation | Seau de jetons par connexion (75 msg/s, actions de lobby ×5) ; excès → `rate_limit` puis déconnexion | ✅ |
| Rejeu / désordre d'entrées | Numéro de séquence croissant obligatoire | ✅ |
| Trop de connexions | `MAX_CONNECTIONS` (60), `MAX_PER_IP` (6) → fermeture 1013 « busy » | ✅ |
| Abus de création de salles | `MAX_ROOMS` (8 au lancement ; 12 mesurés comme sûrs en local) global + `ROOM_CREATE_PER_MIN` (6) par IP ; lobbys privés abandonnés fermés après `LOBBY_MAX_MIN` (15) | ✅ |
| Usurpation d'IP | En-têtes proxy (`X-Real-IP`, `X-Forwarded-For`) pris en compte **seulement** avec `TRUST_PROXY` (auto sur Railway) | ✅ |
| WebSocket intersite | Origine autorisée = domaine du jeu (+ `ALLOWED_ORIGINS`) ; clients sans Origin (applis natives, outils) acceptés | ✅ |
| Sessions / reconnexion | Jeton aléatoire 128 bits, onglet seulement (`sessionStorage`) ; remplacement de l'ancien socket ; oubli 10 min après départ | ✅ (reprise testée en e2e) |
| Fuite mémoire | Salles terminées supprimées après 60 s, salles vides supprimées, jetons orphelins purgés, compteurs anti-abus purgés | ✅ (load test : salles restantes) |
| Crash | Exception dans un message → seul ce client est déconnecté ; exception dans une salle → seule cette salle est arrêtée ; erreur non rattrapée → sortie et redémarrage par la plateforme | ✅ isolation par conception |
| Admin / statistiques | `/admin`, `/admin.json`, `/metrics` : 404 sans `METRICS_KEY` correcte (comparaison à temps constant, ≥ 16 caractères, en-tête `Authorization: Bearer`) | ✅ |
| Fichiers servis | Liste blanche fixe (pas de traversée de chemin) | ✅ |
| En-têtes HTTP | CSP stricte (scripts autorisés par empreinte SHA-256, `connect-src 'self'`, `frame-ancestors 'self'`, `object-src 'none'`), `nosniff`, `no-referrer`, COOP, Permissions-Policy, HSTS derrière HTTPS | ✅ |
| Messages d'erreur | Codes génériques côté client, détails seulement dans les journaux serveur | ✅ |
| Journaux | Pas de pseudo ni d'IP dans les journaux | revue de code |
| Secrets | Aucun secret dans le dépôt ; `.env` ignoré ; `METRICS_KEY` uniquement en variable d'environnement | revue |
| Dépendances | 1 dépendance d'exécution (`ws`, intégrée au bundle) ; lockfile ; CI | — |

## Limites connues / à surveiller
- Une seule instance : une attaque par saturation au-delà des limites dégrade le service (les limites l'empêchent de tomber). Pas de protection DDoS réseau au-delà de celle de l'hébergeur.
- Pas de modération des pseudos (filtre de caractères seulement) → prévoir un filtre de mots / signalement si la bêta s'ouvre largement.
- Le paramètre `?server=` (développement) est neutralisé en production par la CSP (`connect-src 'self'`).
- Le lockfile a été reconstitué hors ligne à partir des versions installées (sommes d'intégrité npm officielles) : la CI (`npm ci`) le vérifie au premier passage.
