# Feuille de route Android / iOS (préparation — rien n'est publié)

Le jeu est un fichier web unique (`dist/index.html`) ; l'emballer avec **Capacitor** réutilise 100 % du code. Le serveur ne change pas.

| Sujet | Plan | Effort |
|---|---|---|
| Emballage | `@capacitor/core` + `@capacitor/android` + `@capacitor/ios` ; `webDir: dist` ; build avec `BOT_SERVER_URL=https://<domaine>` (le client se connecte alors en `wss://<domaine>/ws`, déjà supporté) | 1 j |
| Origine WebSocket | Ajouter `capacitor://localhost` (iOS) et `https://localhost` (Android) à `ALLOWED_ORIGINS` | 5 min |
| Android App Bundle | `./gradlew bundleRelease` → `.aab` signé (clé d'upload Play App Signing, à conserver hors dépôt) | 0,5 j |
| iOS | Xcode sur Mac (ou service de build cloud), certificat + profil de distribution, archive → App Store Connect | 1–2 j |
| Icônes / splash | Partir de `src/static/icon-512.png` (original) → `@capacitor/assets generate` | 0,5 j |
| Orientation | Paysage verrouillé (`android:screenOrientation="sensorLandscape"`, `UISupportedInterfaceOrientations` paysage) | 1 h |
| Zones sûres | Déjà gérées en CSS (`env(safe-area-inset-*)`, `viewport-fit=cover`) ; vérifier encoche + barre gestuelle | test |
| Partage natif | `@capacitor/share` + `@capacitor/filesystem` pour les clips (le Web Share avec fichiers n'existe pas dans toutes les WebViews) | 0,5 j |
| Export vidéo | MediaRecorder : OK Android WebView récent ; iOS WKWebView à vérifier (repli PNG existant) | test |
| Captures stores | Générables avec les scripts Playwright existants (paysage 844×390 @2x et 1280×720) + vrais appareils | 0,5 j |
| Déclarations de confidentialité | Google « Data safety » et Apple « Privacy Nutrition Label » à remplir d'après PRIVACY-DRAFT.md (identifiant de statistiques optionnel, pas de suivi publicitaire, pas de données liées à l'identité) | 0,5 j |
| Classification d'âge | Questionnaire IARC (Google) / Apple : violence de dessin animé légère, interactions entre joueurs (pseudos) | 1 h |
| Versionnage | `versionName` = version SemVer du `package.json`, `versionCode` incrémenté par la CI | 1 h |
| Comptes | Google Play : 25 $ une fois (+ 12 testeurs pendant 14 jours pour un compte personnel) ; Apple : 99 $/an | — |

Pré-requis avant de lancer ce chantier : bêta web en ligne, retours de joueurs, tests sur vrais téléphones.
