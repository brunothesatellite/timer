# Rotation Séminaire

Gestionnaire de temps pour une rotation de séminaire : ateliers, transitions, sirène, animations et mode debug.

## Fonctionnalités

- **6 ateliers**, chacun suivi d'une **transition de 5 minutes** (y compris le dernier atelier).
- **Heures de fin fixes** : un atelier démarré plus tôt dure plus longtemps ; un atelier démarré plus tard est raccourci, mais se termine toujours à l'heure planifiée.
- Démarrage immédiat ou programmé, avec un **sélecteur d'heure au format 24 h**.
- **Horloge actuelle** affichée en grand sous le titre, mise à jour en temps réel.
- **Sirène de 10 secondes** à la fin de chaque atelier et de chaque transition, sauf à la toute fin de la session.
- **Annonce « Atelier x »** au démarrage de chaque atelier.
- **Compte à rebours rouge 5 → 1** sur les 5 dernières secondes de chaque atelier.
- **Feu d'artifice silencieux plein écran de 10 secondes** à la fin de chaque atelier, y compris le dernier.
- Indicateurs : atelier en cours, temps restant total et durée réelle de l'atelier.
- **Manuel d'utilisation intégré** via le menu **☰**.
- **Mode debug** : 6 ateliers de 15 s et transitions de 15 s, accessible depuis le menu.
- **Réglette d'opacité du filtre de fond**, mémorisée dans le navigateur.
- **Frise de session fixe en bas** : ateliers et transitions avec heures absolues, zones terminées grisées et curseur rouge temps réel.

## Utilisation

### Démarrer une session

- **Démarrer la session** : lance immédiatement l'atelier 1.
- **Démarrer à :** : choisissez l'heure et les minutes en **24 h**, puis cliquez sur le bouton. L'heure proposée par défaut est **09:50** et reste modifiable. Un compte à rebours s'affiche et la session démarre automatiquement.
- Si l'heure est déjà passée, le démarrage est programmé pour le lendemain.
- **Annuler la programmation** : annule le démarrage programmé.

### Menu ☰

Le menu en haut à droite regroupe :

- le **manuel d'utilisation** ;
- **Test Sirène** : joue la sirène de fin de phase pendant 10 secondes (grisé pendant une session) ;
- le bouton **Arrêter la session**, rouge et grisé tant qu'aucune session n'est active ;
- le bouton **Debug 15s** ;
- la **réglette d'opacité du filtre de fond** (0 % à 100 %, 85 % par défaut), dont la valeur est enregistrée dans le navigateur.

### Déroulement

1. L'atelier démarre et « Atelier x » s'affiche en grand au centre.
2. Le chronomètre décompte le temps restant. Dans les 5 dernières minutes, l'écran clignote en rouge avec le message « Changement d'atelier imminent ! ».
3. Dans les 5 dernières secondes, un compte à rebours rouge **5 → 1** s'affiche.
4. À la fin de l'atelier, la sirène et le feu d'artifice se lancent, puis la transition de 5 minutes démarre automatiquement. Chaque atelier est suivi d'une transition, y compris le dernier : après le feu d'artifice du dernier atelier, la transition finale mène à l'écran de fin.
5. Le bouton **« Lancer l'atelier suivant ➔ »** apparaît dès le début de la transition, sauf pour la dernière : il permet de l'écourter.
6. À la fin de la transition, la sirène retentit et l'écran clignote. L'atelier suivant ne démarre pas tout seul : cliquez sur **« Lancer l'atelier suivant ➔ »**. Pour la dernière transition, l'écran de fin s'affiche à la fin du temps total.
7. Le temps total continue de s'écouler pendant les pauses et l'attente. Chaque atelier conserve son heure de fin planifiée : démarré plus tôt, il dure plus longtemps ; démarré plus tard, il dure moins longtemps. Les ateliers suivants ne sont pas décalés.
8. À la fin du temps total, l'écran affiche « Séminaire Terminé » et le bouton de départ devient « Recommencer ».

Pendant toute la session, la frise fixe en bas de page affiche le planning complet des ateliers et transitions. Les zones passées sont grisées ; le curseur rouge suit l'heure réelle.

### Arrêter ou reprendre

- **Arrêter la session** : dans le menu **☰**, demande une confirmation, puis réinitialise les chronomètres, les ateliers, la programmation et la sirène. Le bouton est grisé tant qu'aucune session n'est active. Cette action est irréversible.
- **Rafraîchissement** : la progression est enregistrée dans le navigateur. Recharger la page reprend la session au bon moment.
- **Fermeture de l'onglet** : la session n'est pas mise en pause. Le temps continue de s'écouler et la reprise tient compte du temps écoulé.

### Mode debug

- Le bouton **Debug 15s** du menu **☰** lance une session de test courte : **6 ateliers de 15 secondes** et **6 transitions de 15 secondes** (3 minutes au total).
- Il est désactivé dès qu'une session est en cours, puis réactivé à la fin ou après un arrêt.
- Ce mode est réservé aux tests de l'enchaînement.

## Configuration

Le titre et le sous-titre ainsi que les paramètres de session sont définis dans [`conf.js`](conf.js) :

- `totalSessionMins` : durée totale de la session (120 minutes) ;
- `transitionMins` : durée d'une transition (5 minutes) ;
- `numAteliers` : nombre d'ateliers (6) ;
- `warningBeforeTransitionMins` : avertissement avant la fin d'un atelier (5 minutes) ;
- `sirenDurationMs` : durée de la sirène (10 000 ms) ;
- `defaultScheduleTime` : heure proposée par défaut (09:50) ;
- `debugAtelierSecs`, `debugTransitionSecs`, `debugNumAteliers` et `debugWarningSecs` : réglages du mode debug.

Le nombre de transitions est égal au nombre d'ateliers. La durée totale doit donc rester supérieure au cumul des transitions (6 × 5 minutes) pour que les 6 ateliers disposent d'une durée utile. Avec la configuration actuelle, chaque atelier dure 15 minutes.

## Déploiement

Application **100 % statique**, sans build ni dépendance serveur. Servez `index.html`, `script.js`, `style.css`, `conf.js` et `background.jpg` depuis un serveur HTTP statique, ou ouvrez `index.html` dans un navigateur.

L'archive de déploiement est disponible dans la release GitHub du projet.

## Structure

```text
index.html
script.js
style.css
conf.js
background.jpg
README.md
```
