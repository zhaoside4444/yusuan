# Yusuan 预算

Application web de suivi de budget et de dépenses, pensée pour un usage personnel et professionnel (prestations avec acompte, dépenses perso/pro, suivi des prix, listes de courses, analyse et projections).

> MVP web (HTML/CSS/JS, sans dépendance, sans build) — testé sur Chrome/Edge. Objectif à terme : application Android (Kotlin + Compose).

## Fonctionnalités

- **Accueil** : budget du mois, dépenses, reste à dépenser, répartition Pro/Perso, dernières dépenses.
- **Prestations** : acompte, budget, total, marge, reste à facturer, alertes à 70 / 90 / 100 % pour ne pas dépasser l'acompte.
- **Dépenses** : catégorie obligatoire, niveau de nécessité (indispensable / besoin / dispensable), Pro ou Perso, rattachement à une prestation, quantité + unité + prix de référence (€/kg, €/L, €/pièce).
- **Prix** : historique des prix de référence par produit et par enseigne.
  - **Achat réel** : impacte le budget.
  - **Relevé de prix** : prix constaté (magasin, prospectus), **sans impact budget**, pour suivre le marché.
- **Listes de courses** : listes rattachables à une prestation et/ou au budget d'un mois, prix optionnel, quantités modifiables, article indisponible, fusion des doublons, conversion des articles cochés en dépenses réelles.
- **Budget** : budget global mensuel modifiable (exception pour un mois ou valeur par défaut), enveloppes par catégorie, abonnements et crédits (date de début, jour d'échéance, période de remboursement/engagement).
- **Analyse** : comparateur dépenses / budget sur 3, 6, 12 mois, année en cours, année précédente ou période personnalisée ; évolution des prix avec projection (+30 / +90 / +180 jours).
- **Données** : stockage local (`localStorage`, clé `yusuan_v1`), export CSV, sauvegarde/restauration JSON, réinitialisation avec données de démonstration.
- **Navigation** : barre inférieure `Accueil`, `Courses`, `+`, `Budget`, `Plus`, avec bouton retour (ferme d'abord le panneau ouvert).

## Lancer l'application

Aucune installation nécessaire.

```bash
# à la racine du projet
python -m http.server 8765
```

Puis ouvrir <http://localhost:8765/index.html>.

> Un simple double-clic sur `index.html` fonctionne aussi, mais un serveur local évite les restrictions du navigateur (`file://`).

## Déploiement (GitHub Pages)

Un workflow GitHub Actions (`.github/workflows/deploy-pages.yml`) vérifie la syntaxe du code puis publie le site sur GitHub Pages à chaque push sur `main`.

- URL attendue : <https://zhaoside4444.github.io/yusuan/>
- Prérequis (une seule fois) : dans **Settings → Pages**, choisir **Source : GitHub Actions**.
- Déclenchement manuel possible depuis l'onglet **Actions** (`workflow_dispatch`).

## Application Android (APK)

L'application web est empaquetée avec **Capacitor** (projet natif dans `android/`). L'APK fonctionne hors-ligne : les fichiers web sont embarqués dans l'APK.

### Obtenir l'APK

1. Aller dans l'onglet **Actions** du dépôt → workflow **Build Android APK**.
2. Ouvrir le dernier run réussi → section **Artifacts** → télécharger `yusuan-debug-apk`.
3. Sur le téléphone, ouvrir `yusuan-debug.apk` et autoriser l'installation d'applications inconnues.

Un APK est aussi construit automatiquement à chaque push sur `main`. Pour créer une **Release GitHub** avec l'APK attaché, pousser un tag :

```bash
git tag v0.1.0
git push origin v0.1.0
```

> L'APK est signé avec la clé **debug** (suffisant pour installer et tester). Pour une publication sur le Play Store, il faudra une signature release (keystore + secrets GitHub).

### Compiler localement (optionnel)

Prérequis : Node.js 20+, JDK 21, Android SDK (ou Android Studio).

```bash
npm ci
npm run build:web
npx cap sync android
cd android
./gradlew assembleDebug
```

APK généré : `android/app/build/outputs/apk/debug/app-debug.apk`.

### Notes Android

- Bouton retour physique géré (ferme les panneaux, remonte l'historique, quitte sur l'accueil).
- Exports CSV/JSON : ouverture de la feuille de partage Android pour enregistrer le fichier (Fichiers, Drive, etc.).
- Les données restent stockées localement dans l'application (`localStorage` du WebView).

## Structure

| Fichier | Rôle |
| --- | --- |
| `index.html` | Structure de l'interface, pages et modales |
| `styles.css` | Styles (thème clair, responsive mobile) |
| `app.js` | État, logique métier, rendu, migrations, export/import |
| `manifest.json` | Métadonnées PWA |
| `favicon.svg` | Icône (算 rouge sur fond blanc) |
| `package.json` | Scripts de build et dépendances Capacitor |
| `capacitor.config.json` | Configuration de l'application Android |
| `scripts/build-web.mjs` | Prépare `www/` (assets embarqués dans l'APK) |
| `assets/icon.png` | Source de l'icône Android |
| `android/` | Projet Android natif (Capacitor) |

## Données et confidentialité

- Toutes les données restent **locales** dans le navigateur. Aucun serveur, aucun compte.
- Sauvegarde recommandée : `Plus → Exporter JSON` avant de vider le cache du navigateur.
- Les montants sont stockés en **centimes** (entiers) pour éviter les erreurs d'arrondi.

## Limites connues (MVP)

- Pas encore d'OCR de ticket ni de classification automatique par IA.
- Pas de synchronisation multi-appareils.
- Stockage lié au navigateur utilisé (pas de base de données).

## Pistes

- Application Android 100 % native (Kotlin + Compose) à terme.
- OCR de tickets + catégorisation assistée.
- Signature release et publication sur le Play Store.
