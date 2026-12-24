import { AGENCY_GUIDES } from "./guides-agencies.js";
import { FILE_GUIDES } from "./guides-files.js";
import { REGISTRY_GUIDES } from "./guides-registry.js";
import { SOCIAL_GUIDES } from "./guides-social.js";
import type { AssistedGuide } from "./schema.js";

/** Conteúdo conferido nos sites oficiais. O Admin edita por cima, sem programar. */
export const ASSISTED_GUIDES: readonly AssistedGuide[] = [
  ...SOCIAL_GUIDES,
  ...REGISTRY_GUIDES,
  ...AGENCY_GUIDES,
  ...FILE_GUIDES,
];

export const getDefaultGuide = (key: string) => ASSISTED_GUIDES.find((guide) => guide.key === key);
