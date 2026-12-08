// Compatibility entry point: the mounting subsystem lives in ./mounts.mjs.
export {
  MountError,
  MountRegistry,
  LinkRegistry,
  MountBoard,
  CatalogueLinks,
  LinkError,
  normalizeMount,
  normalizeLink,
  readMount,
  readLink,
  parseMount,
  parseLink,
  mountRouteRow,
  linkRouteRow,
  createMountRegistry,
  createLinkRegistry,
  attachMount,
  attachLink,
} from './mounts.mjs';
export { routePath } from './paths.mjs';
