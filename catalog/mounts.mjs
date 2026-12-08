import { parentPath, routePath } from './paths.mjs';

/**
 * Cross-volume mounts (挂接).
 *
 * A mount is a catalogue declaration that places an already published page at
 * a second position in another volume. The mount owns its own route path and
 * directory lineage, but it keeps the source page's entry module, so both
 * positions load and count the very same module bytes.
 */

export class MountError extends Error {}

function comparePosition(a, b) {
  return a.order - b.order || a.path.localeCompare(b.path);
}

function canonicalMap(routes) {
  if (routes instanceof Map) return routes;
  const map = new Map();
  for (const row of routes ?? []) {
    map.set(routePath(row.path), row);
  }
  return map;
}

/**
 * Validate one cataloguer instruction against the original (non-mount) routes.
 * Returns the frozen, normalized declaration stored in the catalogue/session.
 */
export function normalizeMount(input, routes) {
  const canonical = canonicalMap(routes);
  if (!input || typeof input !== 'object') {
    throw new MountError('A mount needs a declaration');
  }
  const path = routePath(input.path);
  const source = routePath(input.source);
  if (path === '/') {
    throw new MountError('The catalogue cover cannot be mounted at another position');
  }
  if (source === '/') {
    throw new MountError('The catalogue cover cannot be mounted as a page');
  }
  if (path === source) {
    throw new MountError('A mount must sit at a path different from its source');
  }
  const sourceRoute = canonical.get(source);
  if (!sourceRoute) {
    throw new MountError('Mount source is not an original catalogue page: ' + source);
  }
  let order = input.order;
  if (order === undefined || order === null || order === '') order = sourceRoute.order;
  if (!Number.isSafeInteger(order) || order < 0) {
    throw new MountError('Invalid reading order for mount at ' + path);
  }
  const title = typeof input.title === 'string' && input.title.trim()
    ? input.title.trim()
    : String(sourceRoute.title).trim();
  const description = typeof input.description === 'string'
    ? input.description
    : String(sourceRoute.description ?? '');
  return Object.freeze({ path, source, title, order, description });
}

export const readMount = normalizeMount;
export const parseMount = normalizeMount;

/** Build the route-shaped row that a mount contributes to a RouteTree. */
export function mountRouteRow(link, sourceRoute) {
  return Object.freeze({
    path: link.path,
    title: link.title,
    entry: sourceRoute.entry,
    order: link.order,
    description: link.description,
    mount: Object.freeze({ source: link.source }),
  });
}

/**
 * Registry of mount declarations for one catalogue build or one reading
 * session. Attachments are validated against the original routes and against
 * the positions already occupied by earlier mounts.
 */
export class MountRegistry {
  constructor(routes = [], mounts = []) {
    this.canonical = canonicalMap(routes);
    this.links = new Map();
    for (const declaration of mounts) this.attach(declaration);
  }

  attach(input) {
    const link = normalizeMount(input, this.canonical);
    if (this.canonical.has(link.path) || this.links.has(link.path)) {
      throw new MountError('A catalogue page already occupies the mount path ' + link.path);
    }
    const parent = parentPath(link.path);
    if (parent !== null && !this.canonical.has(parent) && !this.links.has(parent)) {
      throw new MountError('Mount position is missing its parent catalogue branch: ' + parent);
    }
    this.links.set(link.path, link);
    return link;
  }

  detach(path) {
    return this.links.delete(routePath(path));
  }

  get(path) {
    return this.links.get(routePath(path)) ?? null;
  }

  has(path) {
    return this.links.has(routePath(path));
  }

  isMount(path) {
    return this.links.has(routePath(path));
  }

  /** The original catalogue path behind a mount (the path itself otherwise). */
  resolve(path) {
    const key = routePath(path);
    return this.links.get(key)?.source ?? key;
  }

  sourceRoute(path) {
    return this.canonical.get(this.resolve(path)) ?? null;
  }

  mountsOf(source) {
    const key = routePath(source);
    return this.list().filter(link => link.source === key).map(link => link.path);
  }

  list() {
    return [...this.links.values()].sort(comparePosition);
  }

  declarations() {
    return this.list().map(link => ({ ...link }));
  }

  /** Route rows to merge into the base RouteTree. */
  rows() {
    return this.list().map(link =>
      mountRouteRow(link, this.canonical.get(link.source)),
    );
  }
}

export function createMountRegistry(routes, mounts) {
  return new MountRegistry(routes, mounts);
}

/** Convenience functional entry point used by cataloguing actions. */
export function attachMount(registry, input) {
  return registry.attach(input);
}

// Vocabulary aliases for callers that describe the feature as "linking".
export const LinkRegistry = MountRegistry;
export const MountBoard = MountRegistry;
export const CatalogueLinks = MountRegistry;
export const LinkError = MountError;
export const normalizeLink = normalizeMount;
export const readLink = normalizeMount;
export const parseLink = normalizeMount;
export const linkRouteRow = mountRouteRow;
export const createLinkRegistry = createMountRegistry;
export const attachLink = attachMount;
