export type ScribeRemoteMedia = { id: string; name: string; url: string; size?: number };

export type ScribeExportMediaCache = {
  files: Map<string, File>;
  cleanup: () => Promise<void>;
};

/** Copy only timeline-used remote assets to OPFS with bounded memory. */
export async function cacheScribeMediaForExport(
  sources: readonly ScribeRemoteMedia[],
  onProgress: (progress: { doneBytes: number; totalBytes: number; currentName: string; currentBytes: number }) => void,
): Promise<ScribeExportMediaCache> {
  const storage = navigator.storage as StorageManager & { getDirectory?: () => Promise<FileSystemDirectoryHandle> };
  if (typeof storage?.getDirectory !== "function") {
    throw new Error("Le stockage local en flux (OPFS) n’est pas disponible dans cette fenêtre. Réessaie dans la version bureau à jour.");
  }
  const root = await storage.getDirectory();
  const knownTotal = sources.reduce((sum, source) => sum + (Number.isFinite(source.size) ? Number(source.size) : 0), 0);
  const files = new Map<string, File>();
  const temporaryNames: string[] = [];
  let doneBytes = 0;
  let lastProgressAt = 0;
  const cleanup = async () => {
    await Promise.all(temporaryNames.map((name) => root.removeEntry(name).catch(() => undefined)));
    temporaryNames.length = 0;
  };

  try {
    for (const [index, source] of sources.entries()) {
      const response = await fetch(source.url, { cache: "no-store" });
      if (!response.ok) throw new Error(`Téléchargement de ${source.name} impossible (HTTP ${response.status}).`);
      if (!response.body) throw new Error(`Le navigateur ne permet pas le transfert en flux de ${source.name}.`);
      const contentLength = Number(response.headers.get("content-length"));
      const sourceSize = Number.isFinite(source.size) && Number(source.size) > 0
        ? Number(source.size)
        : Number.isFinite(contentLength) ? contentLength : 0;
      const filename = `.scribe-export-cache-${Date.now()}-${index}-${crypto.randomUUID()}.tmp`;
      temporaryNames.push(filename);
      const handle = await root.getFileHandle(filename, { create: true });
      const writable = await handle.createWritable({ keepExistingData: false });
      const reader = response.body.getReader();
      let currentBytes = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value) continue;
          await writable.write(value);
          currentBytes += value.byteLength;
          const now = Date.now();
          if (now - lastProgressAt >= 180) {
            lastProgressAt = now;
            onProgress({ doneBytes, totalBytes: knownTotal, currentName: source.name, currentBytes });
          }
        }
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => undefined);
        throw error;
      } finally {
        reader.releaseLock();
      }
      const file = await handle.getFile();
      if (!file.size) throw new Error(`Le média ${source.name} est vide.`);
      files.set(source.id, new File([file], source.name, { type: file.type || "application/octet-stream", lastModified: Date.now() }));
      doneBytes += sourceSize || currentBytes;
      onProgress({ doneBytes, totalBytes: knownTotal || doneBytes, currentName: source.name, currentBytes });
    }
    return { files, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
