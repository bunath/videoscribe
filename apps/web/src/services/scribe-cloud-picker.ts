import { isScribeEmbedded } from "../scribe-embed";

export const SCRIBE_OPEN_CLOUD_PICKER = "SCRIBE_OPEN_CLOUD_PICKER";

// Asks the Scribe host to open its cloud media picker ("Depuis Scribe").
// Returns false outside the Scribe iframe, where there is no host to ask.
export const requestScribeCloudPicker = (): boolean => {
  if (!isScribeEmbedded() || window.parent === window) return false;
  window.parent.postMessage({ type: SCRIBE_OPEN_CLOUD_PICKER }, window.location.origin);
  return true;
};
