import { containsPath, parentPath, prefixes, routePath } from './paths.mjs';

function readRoute(input) {
  const path = routePath(input.path);
  if (!input.title?.trim() || !input.entry?.trim()) {
    throw new Error('Incomplete route at ' + path);
  }
  if (!Number.isInteger(input.order) || input.order < 0) {
    throw new Error('Invalid reading order at ' + path);
  }
  const route = {
    path,
    title: input.title.trim(),
    entry: input.entry,
    order: input.order,
    description: String(input.description ?? ''),
  };
  if (input.mount !== undefined && input.mount !== null) {
    if (typeof input.mount !== 'object' || typeof input.mount.source !== 'string') {
      throw new Error('Invalid mount link at ' + path);
    }
    route.mount = Object.freeze({ source: routePath(input.mount.source) });
  }
  return Object.freeze(route);
}

function compareRoutes(a, b) {
  return a.order - b.order || a.path.localeCompare(b.path);
}

export class RouteTree {
  constructor(rows) {
    this.routes = new Map();
    this.branches = new Map();
    for (const row of rows) {
      const route = readRoute(row);
      if (this.routes.has(route.path)) {
        throw new Error('Repeated route ' + route.path);
      }
      this.routes.set(route.path, route);
      this.branches.set(route.path, []);
    }
    if (!this.routes.has('/')) {
      throw new Error('Missing catalogue cover');
    }
    for (const route of this.routes.values()) {
      const parent = parentPath(route.path);
      if (parent === null) continue;
      if (!this.branches.has(parent)) {
        throw new Error('Missing parent ' + parent);
      }
      this.branches.get(parent).push(route);
    }
    for (const routes of this.branches.values()) {
      routes.sort(compareRoutes);
      Object.freeze(routes);
    }
    for (const route of this.routes.values()) {
      if (!route.mount) continue;
      const source = this.routes.get(route.mount.source);
      if (!source) {
        throw new Error('Mount ' + route.path + ' points at unknown page ' + route.mount.source);
      }
      if (source.mount) {
        throw new Error('Mount ' + route.path + ' must attach to an original page, not another mount');
      }
    }
  }

  get(path) {
    const key = routePath(path);
    const route = this.routes.get(key);
    if (!route) throw new Error('Unknown catalogue page ' + key);
    return route;
  }

  isMount(path) {
    return this.get(path).mount !== undefined;
  }

  /** The original catalogue path that a mount position refers to. */
  mountSource(path) {
    const route = this.get(path);
    return route.mount ? route.mount.source : route.path;
  }

  /** All mount positions attached to the given original page. */
  mountsOf(source) {
    const key = routePath(source);
    return [...this.routes.values()]
      .filter(route => route.mount?.source === key)
      .map(route => route.path)
      .sort((a, b) => a.localeCompare(b));
  }

  children(path) {
    return this.branches.get(this.get(path).path);
  }

  lineage(path) {
    return prefixes(this.get(path).path).map(key => this.get(key));
  }

  subtree(path) {
    const root = this.get(path);
    const found = [];
    const walk = route => {
      found.push(route);
      for (const child of this.children(route.path)) walk(child);
    };
    walk(root);
    return found;
  }

  inReadingOrder(paths) {
    const keys = new Set(paths.map(path => this.get(path).path));
    return this.subtree('/').filter(route => keys.has(route.path));
  }

  neighbors(path) {
    const index = this.subtree('/');
    const pos = index.findIndex(route => route.path === this.get(path).path);
    return {
      previous: index[pos - 1] ?? null,
      next: index[pos + 1] ?? null,
      up: this.lineage(path).at(-2) ?? null,
    };
  }

  search(query, prefix = '/') {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return this.subtree(prefix).filter(route => {
      const label = [route.title, route.description, route.path].join(' ').toLowerCase();
      return containsPath(prefix, route.path) && terms.every(term => label.includes(term));
    });
  }
}
