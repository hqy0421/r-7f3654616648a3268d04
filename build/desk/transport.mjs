export class DeskConnection {
  constructor(origin) {
    this.origin = origin;
    this.session = '';
    this.base = '';
  }

  async request(path, options = {}) {
    const url = new URL(path, this.origin);
    const response = await fetch(url, {
      method: options.method ?? 'GET',
      cache: 'no-store',
      headers: options.body ? { 'Content-Type': 'application/json' } : {},
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const result = await response.json();
    if (!response.ok && !(options.acceptConflict && response.status === 409)) {
      throw new Error(result.error ?? 'Reading desk returned ' + response.status);
    }
    return result;
  }

  async connect() {
    const [run, catalogue, specimen] = await Promise.all([
      this.request('/runs', { method: 'POST' }),
      this.request('/manifest.json'),
      this.request('/specimen.json'),
    ]);
    if (run.build !== catalogue.build) throw new Error('Build changed during connection');
    this.session = run.session;
    this.base = new URL(run.base, this.origin).toString();
    return { catalogue, specimen };
  }

  endpoint(action) {
    if (!this.session) throw new Error('Reading desk is disconnected');
    return '/runs/' + this.session + '/' + action;
  }

  receipts() {
    return this.request(this.endpoint('receipts'));
  }

  review(draft) {
    return this.request(this.endpoint('review'), { method: 'POST', body: draft });
  }

  issue(draft) {
    return this.request(this.endpoint('issue'), {
      method: 'POST',
      body: draft,
      acceptConflict: true,
    });
  }

  editions() {
    return this.request(this.endpoint('editions'));
  }

  edition(id) {
    return this.request(this.endpoint('editions/' + encodeURIComponent(id)));
  }

  mounts() {
    return this.request(this.endpoint('mounts'));
  }

  attachMount(body) {
    return this.request(this.endpoint('mounts'), { method: 'POST', body });
  }

  detachMount(path) {
    return this.request(this.endpoint('mounts/' + encodeURIComponent(path)), { method: 'DELETE' });
  }

  // Alternate "links" vocabulary, served by the same session overlay.
  links() {
    return this.request(this.endpoint('links'));
  }

  attachLink(body) {
    return this.request(this.endpoint('links'), { method: 'POST', body });
  }

  detachLink(path) {
    return this.request(this.endpoint('links/' + encodeURIComponent(path)), { method: 'DELETE' });
  }
}
