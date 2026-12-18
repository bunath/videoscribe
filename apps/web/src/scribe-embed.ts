/** Runtime embed detection survives static builds even when the build flag is absent. */
export const isScribeEmbedded = (): boolean =>
  import.meta.env.VITE_SCRIBE_EMBEDDED === "1" ||
  (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("embedded") === "true");
