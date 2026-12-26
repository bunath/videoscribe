import type { MediaItem } from "@openreel/core";
import { deleteMediaBlob, loadProjectMedia, saveMediaBlob } from "./media-storage";

// Cache local des médias Scribe.
//
// Les blobs importés sur ce PC sont déjà persistés par le magasin de médias
// (media-storage, IndexedDB). Ce module couvre le côté Scribe : à la
// réouverture, le projet arrive sans blob et l'éditeur retélécharge chaque
// média depuis le cloud. Ici, la réouverture relit d'abord le magasin local,
// et un blob téléchargé depuis le cloud y est rangé pour la fois suivante.
//
// Tout est au mieux : un stockage indisponible ne bloque jamais le montage,
// le média est alors téléchargé depuis le cloud comme aujourd'hui.

/** Un blob stocké ne correspond à son média que si les tailles concordent : l'identifiant est stable, mais le fichier derrière une référence cloud peut être remplacé. */
function blobMatches(item: MediaItem, blob: Blob): boolean {
  const expected = item.metadata.fileSize;
  return !(expected > 0) || blob.size === expected;
}

/** Rattache aux médias sans blob ceux que le magasin local connaît déjà. Renvoie le tableau reçu quand rien ne change. */
export async function restoreScribeMediaBlobs(projectId: string, items: MediaItem[]): Promise<MediaItem[]> {
  let stored;
  try {
    stored = await loadProjectMedia(projectId);
  } catch {
    return items;
  }
  if (stored.length === 0) return items;
  const byId = new Map(stored.map((record) => [record.id, record.blob]));
  let changed = false;
  const restored = items.map((item) => {
    if (item.blob instanceof Blob) return item;
    const blob = byId.get(item.id);
    if (!blob || !blobMatches(item, blob)) return item;
    changed = true;
    return { ...item, blob, isPlaceholder: false };
  });
  return changed ? restored : items;
}

/** Range un blob téléchargé depuis Scribe pour la prochaine réouverture. Renvoie false quand le stockage refuse. */
export async function cacheScribeMediaBlob(projectId: string, item: MediaItem, blob: Blob): Promise<boolean> {
  try {
    await saveMediaBlob(projectId, item.id, blob, item.metadata);
    return true;
  } catch {
    return false;
  }
}

/** Range tous les blobs d'un projet (import de paquet : les médias contournent l'import, leurs blobs ne sont pas encore rangés). */
export async function cacheScribeMediaBlobs(projectId: string, items: readonly MediaItem[]): Promise<void> {
  await Promise.allSettled(
    items
      .filter((item): item is MediaItem & { blob: Blob } => item.blob instanceof Blob)
      .map((item) => saveMediaBlob(projectId, item.id, item.blob, item.metadata)),
  );
}

/** Retire un média supprimé du stockage local. */
export async function dropScribeMediaBlob(mediaId: string): Promise<void> {
  try {
    await deleteMediaBlob(mediaId);
  } catch {
    // Entrée absente ou stockage indisponible : rien à faire.
  }
}
