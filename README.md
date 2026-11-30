# Site perso — Noé Bezia

Site statique (HTML/CSS/JS, **aucune étape de build**), DA pixel art / dark fantasy tirée des sprites Aseprite.
Poids initial ≈ 0,4 Mo ; la scène 3DGS (3,7 Mo) n'est téléchargée qu'au clic sur « Ouvrir la porte ».

## Lancer en local

Les modules ES et le Web Worker exigent un serveur HTTP (pas `file://`) :

```bash
cd site
python3 -m http.server 8000      # puis http://localhost:8000
```

## Déployer sur GitHub Pages

1. Créer un dépôt (ex. `thepunisher746000-afk.github.io`) et y pousser **le contenu de `site/`** à la racine.
2. Settings → Pages → Source : *Deploy from a branch*, branche `main`, dossier `/ (root)`.
3. Le site est servi sur `https://thepunisher746000-afk.github.io/`.

Pas besoin d'en-têtes COOP/COEP : le visualiseur 3DGS détecte `crossOriginIsolated` et passe en tri par copie.

## Structure

```
index.html            sections : hero, projets, 3DGS, génération procédurale, MeshAPI, jeu, contact
js/ibb.js             Impossible Battle Boss allégé (physique, IA du boss, minions A*) ; sprites dans assets/ibb/
css/style.css         palette, bordures « pixel », mise en page
js/projects.js        ← LA liste des projets (titre, texte FR + champ en, tags, sprite, liens git) : éditer ici
js/i18n.js            bouton FR/EN : traductions anglaises des éléments marqués data-i18n, tr('fr','en') pour le JS
js/main.js            cartes, filtres, braises, lave (surface à ressorts, gouttes, bulles), chargement paresseux des démos
js/splat.js, nav.js   visualiseur 3DGS (three + gaussian-splats-3d, nav reprise de 3dgs-optimisation/viewer)
js/mapgen.js          portage de projetS8/projet8 (Voronoï + Perlin + WFC)
js/meshapi/           portage de MeshAPI : core.js (Mesh, BVH, MeshManager, systèmes, AST), worker.js, view.js
assets/splat/         a014.splat (views_20 de benchmark_ref_nettoyage_moyen) + 12 poses caméra
assets/meshes/        elephant.off (tests/meshes de meshapi)
assets/sprites/       sprites Aseprite + capture d'Impossible Battle Boss
```

## Choix techniques

- **3DGS** : même pile que le banc de mesure (`@mkkellogg/gaussian-splats-3d` 0.4.7 + three 0.167.1, boucle de rendu
  externe). Version élaguée par les vues avec occultation (114 406 gaussiennes au lieu de 517 513), SH degré 0,
  orientation (+Z) et 12 positions filmées extraites de `scene_A014_cameras.json`.
- **MeshAPI** : portage JS plutôt que CGAL→WASM (Boost + GMP = plusieurs Mo). Composants en `Float32Array` colonnes,
  BVH à plat pour les rayons, calcul dans un Web Worker. Validé contre le test de `generate_dumbbell.cpp` :
  tube ≈ 0,20, sphère gauche jusqu'à 1,0, sphère droite plafonnée à 0,20 par le goulot.
  Non porté : la tétraédrisation CGAL Mesh_3 (BottleNeck sur 3-simplexes) ; c'est le mode Shrinking Ball sur faces qui tourne.
- **Rendu 3D en demi-résolution** + `image-rendering: pixelated` pour MeshAPI : look pixel art et GPU ménagé.

## Corrections apportées au code d'origine

| Projet | Problème | Correctif |
|---|---|---|
| projet8 `Perlin::hash` | `reinterpret_cast<uint32_t*>` d'un `double` : UB, seuls les bits bas de la mantisse | hash entier sur coordonnées quantifiées |
| projet8 `Perlin::at` | `num`/`den` écrasés à chaque itération au lieu d'être multipliés | produits de Lagrange |
| projet8 WFC | repli incohérent (`y < 25` en dur / `y < width*0.5`) | `y < height/2` partout |
| projet8 WFC | collapse = toujours `possibilites[0]` → graine sans effet | tirage par graine, pondéré vers TERRE |
| projet8 blue-noise | points dans `max(w,h)²` puis rognés | échantillonnage direct dans `w×h` |
| projet8 WFC | recalcul global O(n²) par itération, `std::map` indexée par flottants | propagation seule, index entiers |
| meshapi `generate_dumbbell.cpp` | anneau du tube (rayon r) relié à l'équateur de la sphère (rayon R) → cônes | calottes à partir de θ0 = atan2(r, √(R²−r²)) |
| 3dgs `viewer/nav.js` | clavier capturé sur toute la page en mode visite | capturé seulement quand la scène a le focus |
