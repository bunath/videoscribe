import { memo } from "react";

/**
 * Façon Clipchamp : aucun blocage sur le format au démarrage. L'éditeur
 * s'ouvre directement (le projet est créé en 16:9 par défaut) et le format
 * se change plus tard via Taille / Réglages. L'ancien panneau
 * « Démarrez votre projet » (cartes 16:9 / 9:16 / 1:1 / 4:5) a été retiré :
 * ce composant ne rend plus rien. Le choix de format reste disponible dans
 * les réglages du projet.
 */
export const EmptyProjectStart = memo(function EmptyProjectStart() {
  return null;
});
