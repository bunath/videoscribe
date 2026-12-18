import type { MediaItem, Project } from "@openreel/core";
import {
  copyPackagedProject,
  createProjectPackage,
  readProjectPackageContents,
} from "./project-package";

// Export / import portable d'un projet en mode intégré Scribe (format
// OREELPACK01, le même que « Download backup » d'OpenReel) :
// - export : les octets des médias sont lus depuis Scribe (URL temporaire
//   du média, rafraîchie par le pont) ou depuis le blob local ;
// - import : le paquet est ouvert comme une copie indépendante, puis ses
//   médias sont renvoyés à Scribe par le pont (SCRIBE_MEDIA) qui les
//   enregistre dans le dossier d'assets du projet.

/** Retire les liens Scribe d'un projet : après un import, les médias du
 *  paquet sont des blobs à renvoyer à Scribe, pas des fichiers existants.
 *  L'URL d'origine est effacée aussi : c'était un lien temporaire expiré. */
export function stripScribeMediaLinks(project: Project): Project {
  return {
    ...project,
    mediaLibrary: {
      ...project.mediaLibrary,
      items: project.mediaLibrary.items.map((item) => {
        const { scribeFile: _file, scribeReference: _ref, originalUrl: _url, ...rest } = item;
        return rest;
      }),
    },
  };
}

/** Octets d'un média pour l'export : blob local, sinon téléchargement de
 *  son URL Scribe temporaire. `null` si le média est indisponible. */
export async function resolveScribePackageMedia(item: MediaItem): Promise<Blob | null> {
  if (item.blob instanceof Blob) return item.blob;
  if (typeof item.originalUrl === "string" && /^https?:\/\//.test(item.originalUrl)) {
    try {
      const response = await fetch(item.originalUrl);
      if (!response.ok) return null;
      return await response.blob();
    } catch {
      return null;
    }
  }
  return null;
}

/** Paquet portable (.oreelpack) du projet, avec tous ses médias. */
export async function createScribePackage(project: Project): Promise<Blob> {
  return createProjectPackage(project, { resolveMedia: resolveScribePackageMedia });
}

/** Ouvre un paquet comme une copie indépendante, prête à être chargée dans
 *  l'éditeur : nouveaux identifiants (jamais d'écrasement de l'original),
 *  médias sous forme de blobs, sans lien Scribe. */
export async function importScribePackage(file: Blob): Promise<Project> {
  const { project } = await readProjectPackageContents(file);
  return stripScribeMediaLinks(copyPackagedProject(project));
}
