import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { ArchiveManifest } from '../catalog/manifest.mjs';
import { MountRegistry, LinkRegistry, normalizeLink } from '../catalog/mounts.mjs';
import * as linksApi from '../catalog/links.mjs';
import { readSpecimen } from '../catalog/specimen.mjs';
import { VisitJournal } from '../evidence/journal.mjs';
import { ArchiveLoader } from '../navigation/loader.mjs';
import { RouteNavigator } from '../navigation/lifecycle.mjs';
import { examineEdition } from '../release/admission.mjs';
import { EditionShelf } from '../release/edition.mjs';
import { EditionReadingRoom } from '../release/reading-room.mjs';
import { ReleaseSelection } from '../release/selection.mjs';
import { createDeskServer } from '../server/router.mjs';
import { ReadingDesk } from '../desk/model.mjs';

const root = new URL('../', import.meta.url);
const loadJSON = async file => JSON.parse(await readFile(new URL(file, root)));
const document = await loadJSON('build/manifest.json');
const BUILD = document.build;
const specimen = readSpecimen(await loadJSON('sample/specimen.json'));

// The frozen sample ships no mounts. Every mount below is declared by the
// test (or created through the session API), the same way a cataloguer adds
// one from the Cataloguing desk.
const DEMO_MOUNT = Object.freeze({
  path: '/sources/levels',
  source: '/survey/levels',
  title: 'Level reductions',
  order: 9,
  description: 'Test fixture: the Survey levels sheet is also filed in Sources.',
});
const manifest = new ArchiveManifest({ ...document, mounts: [DEMO_MOUNT] });
const pristine = new ArchiveManifest(document);
const moduleFor = async id => import(new URL('build/chunks/' + pristine.graph.asset(id).file, root));
const loopback = 'http://127.0.0.1:4172/runs/sample/chunks/';

function materialsFor(paths, archive = manifest) {
  const visits = paths.map((path, i) => ({
    path,
    entry: archive.tree.get(path).entry,
    status: 'opened',
    initial: 'cold',
    start: i * 10,
    finish: i * 10 + 5,
  }));
  const assets = archive.allocation(paths).rows;
  const timings = assets.map(asset => ({
    file: asset.file, id: asset.id, decoded: asset.bytes, start: 1, end: 3,
  }));
  const receipts = assets.map(asset => ({
    file: asset.file, status: 200, finished: true, bytes: asset.bytes,
  }));
  return { visits, timings, receipts };
}

test('a declared mount has its own catalogue path, lineage and parent volume', () => {
  // The unmodified build contains no mount positions.
  assert.deepEqual(pristine.mounts, []);
  assert.throws(() => pristine.tree.get('/sources/levels'), /Unknown catalogue page/);

  assert.equal(manifest.mounts.some(m => m.path === '/sources/levels' && m.source === '/survey/levels'), true);
  const mount = manifest.tree.get('/sources/levels');
  assert.equal(mount.mount.source, '/survey/levels');
  assert.equal(mount.entry, manifest.tree.get('/survey/levels').entry);
  assert.deepEqual(manifest.tree.lineage('/sources/levels').map(route => route.path),
    ['/', '/sources', '/sources/levels']);
  assert.equal(manifest.tree.neighbors('/sources/levels').up.path, '/sources');
  assert.equal(manifest.canonicalPath('/sources/levels'), '/survey/levels');
  assert.deepEqual(manifest.mountsOf('/survey/levels'), ['/sources/levels']);
  // The original position keeps its own unchanged lineage.
  assert.deepEqual(manifest.tree.lineage('/survey/levels').map(route => route.path),
    ['/', '/survey', '/survey/levels']);

  // The links vocabulary exposes the very same declarations.
  assert.equal(manifest.links, manifest.mounts);
  assert.equal(manifest.withLinks([DEMO_MOUNT]).tree.get('/sources/levels').mount.source, '/survey/levels');
  const linksKeyManifest = new ArchiveManifest({ ...document, links: [DEMO_MOUNT] });
  assert.equal(linksKeyManifest.tree.get('/sources/levels').mount.source, '/survey/levels');
});

test('MountRegistry validates positions, sources and collisions and exposes link aliases', () => {
  assert.equal(LinkRegistry, MountRegistry);
  assert.equal(linksApi.LinkRegistry, MountRegistry);
  assert.equal(linksApi.normalizeLink, linksApi.normalizeMount);
  const aliased = normalizeLink({ path: '/survey/alias-levels', source: '/survey/levels' }, document.routes);
  assert.equal(aliased.path, '/survey/alias-levels');

  const registry = new MountRegistry(document.routes);
  const link = registry.attach({
    path: '/survey/linked-levels', source: '/survey/levels', title: 'Linked levels', order: 7,
  });
  assert.equal(link.path, '/survey/linked-levels');
  const row = registry.rows().find(route => route.path === '/survey/linked-levels');
  assert.equal(row.entry, 'levels');
  assert.deepEqual(row.mount, { source: '/survey/levels' });

  assert.throws(() => registry.attach({ path: '/survey/levels', source: '/sources/citations' }),
    /already occupies/);
  assert.throws(() => registry.attach({ path: '/x/y', source: '/missing/page' }),
    /not an original catalogue page/);
  assert.throws(() => registry.attach({ path: 'sources/levels', source: '/survey/levels' }),
    /absolute catalogue path/);
  assert.throws(() => registry.attach({ path: '/ghost/deep', source: '/survey/levels' }),
    /parent catalogue branch/);
  assert.throws(() => registry.attach({ path: '/survey/levels', source: '/survey/levels' }),
    /different from its source/);

  // A mount can only point at an original route, never at another mount.
  const withMounts = new MountRegistry(document.routes, [DEMO_MOUNT]);
  assert.throws(() => withMounts.attach({ path: '/survey/again', source: '/sources/levels' }),
    /not an original catalogue page/);

  assert.throws(() => new ArchiveManifest({
    ...document,
    mounts: [{ path: '/no-parent/deep', source: '/survey/levels' }],
  }), /parent catalogue branch/);
});

test('opening both positions reuses one module and records path-scoped visits', async () => {
  const imported = [];
  const loader = new ArchiveLoader(manifest, loopback, async url => {
    const id = manifest.assetForResource(url, loopback).id;
    imported.push(id);
    return moduleFor(id);
  });
  const written = [];
  const history = { write: (path, mode) => written.push([path, mode]) };
  const journal = new VisitJournal();
  const nav = new RouteNavigator({
    manifest, specimen, journal, loader, history, changed: () => {},
  });

  const original = await nav.open('/survey/levels');
  const originalModule = loader.ready.get('levels');
  const mounted = await nav.open('/sources/levels');
  const mountedModule = loader.ready.get('levels');

  assert.equal(mountedModule, originalModule);
  assert.deepEqual(imported, ['levels']);
  assert.equal(original.path, '/survey/levels');
  assert.equal(original.mount, null);
  assert.equal(mounted.path, '/sources/levels');
  assert.equal(mounted.mount.source, '/survey/levels');
  assert.deepEqual(mounted.lineage.map(route => route.path), ['/', '/sources', '/sources/levels']);
  assert.equal(mounted.neighbors.up.path, '/sources');

  const rows = journal.snapshot();
  assert.deepEqual(rows.map(row => [row.path, row.entry, row.status]), [
    ['/survey/levels', 'levels', 'opened'],
    ['/sources/levels', 'levels', 'opened'],
  ]);
  assert.equal(rows[0].initial, 'cold');
  // The mount opens after the original: the same entry is already resident.
  assert.equal(rows[1].initial, 'ready');

  await nav.open('/sources/levels');
  assert.equal(journal.snapshot().at(-1).initial, 'ready');
  assert.equal(loader.inventory().attempts.filter(attempt => attempt.entry === 'levels').length, 1);
  assert.deepEqual(written.map(entry => entry[0]),
    ['/survey/levels', '/sources/levels', '/sources/levels']);
});

test('selecting both mount positions counts one module byte copy', () => {
  const both = manifest.allocation(['/survey/levels', '/sources/levels']);
  assert.deepEqual(both.routes.map(route => route.path), ['/survey/levels', '/sources/levels']);
  assert.deepEqual(both.rows.map(row => row.id).sort(), ['levels', 'traverse-math']);
  const entryRow = both.rows.find(row => row.id === 'levels');
  assert.deepEqual(entryRow.pages, ['/survey/levels', '/sources/levels']);
  assert.equal(entryRow.shared, true);
  const mathRow = both.rows.find(row => row.id === 'traverse-math');
  assert.deepEqual(mathRow.pages, ['/survey/levels', '/sources/levels']);
  assert.equal(both.bytes, manifest.graph.weight(['levels', 'traverse-math']));
  assert.equal(both.bytes, entryRow.bytes + mathRow.bytes);
  assert.equal(both.sharedBytes, both.bytes);
  // The two positions never double the closure.
  assert.equal(both.bytes, manifest.allocation(['/survey/levels']).bytes);
  assert.equal(both.bytes, manifest.allocation(['/sources/levels']).bytes);
});

test('the original visit does not admit the mount; the mount visit issues mount-only', () => {
  const canonical = materialsFor(['/survey/levels']);
  const mountAssets = manifest.allocation(['/sources/levels']).rows;
  const mountRequestedWithCanonicalVisit = {
    visits: canonical.visits,
    timings: mountAssets.map(asset => ({
      file: asset.file, id: asset.id, decoded: asset.bytes, start: 1, end: 3,
    })),
    receipts: mountAssets.map(asset => ({
      file: asset.file, status: 200, finished: true, bytes: asset.bytes,
    })),
  };
  const held = examineEdition(manifest, {
    paths: ['/sources/levels'], limits: { bytes: 1 << 20, files: 64 },
  }, mountRequestedWithCanonicalVisit);
  assert.equal(held.admitted, false);
  assert.ok(held.issues.some(issue => issue.code === 'unread-page' && issue.subject === '/sources/levels'));
  assert.ok(!held.issues.some(issue => issue.subject === '/survey/levels'));

  const mountMaterials = materialsFor(['/sources/levels']);
  const shelf = new EditionShelf(manifest, 'mount-unit');
  const { decision, edition } = shelf.issue(
    { paths: ['/sources/levels'], limits: { bytes: 1 << 20, files: 64 } },
    mountMaterials,
  );
  assert.equal(decision.admitted, true);
  assert.equal(edition.navigation.length, 1);
  assert.equal(edition.navigation[0].path, '/sources/levels');
  assert.equal(edition.navigation[0].parent, null);
  assert.equal(edition.navigation[0].entry, 'levels');
  assert.ok(edition.assets.every(asset => asset.consumers.includes('/sources/levels')));

  const room = new EditionReadingRoom(manifest, edition);
  assert.deepEqual(room.frame('/sources/levels').lineage.map(page => page.path), ['/sources/levels']);
  assert.equal(room.target('/sources/levels').title, 'Level reductions');

  // When the Sources volume itself is selected, the issued mount keeps that parent.
  const scoped = materialsFor(['/sources', '/sources/levels']);
  const shelfTwo = new EditionShelf(manifest, 'mount-unit-two');
  const issued = shelfTwo.issue({ paths: ['/sources', '/sources/levels'] }, scoped);
  assert.equal(issued.decision.admitted, true);
  const mountPage = issued.edition.navigation.find(page => page.path === '/sources/levels');
  assert.equal(mountPage.parent, '/sources');
  const roomTwo = new EditionReadingRoom(manifest, issued.edition);
  const frame = roomTwo.frame('/sources/levels');
  assert.deepEqual(frame.lineage.map(page => page.path), ['/sources', '/sources/levels']);
  assert.equal(frame.neighbors.up.path, '/sources');
});

test('loopback mount endpoints are session-private, path-gated and serve the links alias', async t => {
  const server = await createDeskServer({ directory: fileURLToPath(new URL('build/', root)) });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const connect = () => fetch(origin + '/runs', { method: 'POST' }).then(response => response.json());
  const sessionA = await connect();
  const sessionB = await connect();
  const sessionC = await connect();
  const jsonPost = (url, body, method = 'POST') => fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  // Fresh sessions start with no mounts because the sample carries none.
  const mountsA0 = await (await fetch(origin + '/runs/' + sessionA.session + '/mounts')).json();
  assert.deepEqual(mountsA0.mounts, []);
  const linksB0 = await (await fetch(origin + '/runs/' + sessionB.session + '/links')).json();
  assert.deepEqual(linksB0.links, []);
  assert.deepEqual(linksB0.mounts, []);

  const newMount = { path: '/survey/linked-levels', source: '/survey/levels', title: 'Linked levels' };
  const attach = await jsonPost(origin + '/runs/' + sessionA.session + '/mounts', newMount);
  assert.equal(attach.status, 201);
  const attached = await attach.json();
  assert.equal(attached.mount.path, newMount.path);
  assert.equal(attached.link.path, newMount.path);
  assert.ok(attached.mounts.some(mount => mount.path === newMount.path));
  assert.ok(attached.links.some(mount => mount.path === newMount.path));

  assert.equal((await jsonPost(origin + '/runs/' + sessionA.session + '/mounts', newMount)).status, 400);
  assert.equal((await jsonPost(origin + '/runs/' + sessionA.session + '/mounts',
    { path: '/x/y', source: '/missing/page' })).status, 400);

  // Mounts never leak into another session.
  const mountsB = await (await fetch(origin + '/runs/' + sessionB.session + '/mounts')).json();
  assert.ok(!mountsB.mounts.some(mount => mount.path === newMount.path));
  const unknownInB = await jsonPost(origin + '/runs/' + sessionB.session + '/issue', {
    build: BUILD, paths: [newMount.path], visits: [], timings: [],
  });
  assert.equal(unknownInB.status, 400);

  // The /links alias performs the same CRUD against the same session overlay.
  const aliasPath = '/survey/links-alias';
  const linkAttach = await jsonPost(origin + '/runs/' + sessionB.session + '/links',
    { path: aliasPath, source: '/survey/bearings' });
  assert.equal(linkAttach.status, 201);
  const linkBody = await linkAttach.json();
  assert.equal(linkBody.link.path, aliasPath);
  const linkList = await (await fetch(origin + '/runs/' + sessionB.session + '/links')).json();
  assert.ok(linkList.links.some(mount => mount.path === aliasPath));
  const linkDelete = await fetch(origin + '/runs/' + sessionB.session + '/links/' + encodeURIComponent(aliasPath), {
    method: 'DELETE',
  });
  assert.equal(linkDelete.status, 200);
  assert.deepEqual((await linkDelete.json()).links, []);

  // Session A issues its runtime mount after fetching the real shared chunks.
  const overlay = new ArchiveManifest({ ...document, mounts: [attached.mount] });
  const rows = overlay.allocation([newMount.path]).rows;
  for (const row of rows) {
    const response = await fetch(origin + sessionA.base + row.file);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  }
  const issueA = await jsonPost(origin + '/runs/' + sessionA.session + '/issue', {
    build: BUILD,
    paths: [newMount.path],
    visits: [{
      path: newMount.path, entry: 'levels', status: 'opened', initial: 'cold', start: 0, finish: 1,
    }],
    timings: rows.map(row => ({
      file: row.file, id: row.id, decoded: row.bytes, start: 1, end: 3,
      url: origin + sessionA.base + row.file,
    })),
  });
  assert.equal(issueA.status, 201);
  const issuedA = await issueA.json();
  assert.equal(issuedA.edition.navigation[0].path, newMount.path);

  const removed = await fetch(origin + '/runs/' + sessionA.session + '/mounts/' + encodeURIComponent(newMount.path), {
    method: 'DELETE',
  });
  assert.equal(removed.status, 200);
  const afterRemove = await removed.json();
  assert.ok(!afterRemove.mounts.some(mount => mount.path === newMount.path));
  assert.ok(!afterRemove.links.some(mount => mount.path === newMount.path));

  // Session C attaches the flagship mount and delivers its modules, but only
  // the original path was visited: the mount position stays unadmitted.
  const gateMount = { path: '/sources/levels', source: '/survey/levels', title: 'Level reductions' };
  const gateAttach = await jsonPost(origin + '/runs/' + sessionC.session + '/mounts', gateMount);
  assert.equal(gateAttach.status, 201);
  const gateManifest = new ArchiveManifest({ ...document, mounts: [gateMount] });
  const staticRows = gateManifest.allocation([gateMount.path]).rows;
  for (const row of staticRows) {
    const response = await fetch(origin + sessionC.base + row.file);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  }
  const timingPayload = staticRows.map(row => ({
    file: row.file, id: row.id, decoded: row.bytes, start: 1, end: 3,
    url: origin + sessionC.base + row.file,
  }));
  const denied = await jsonPost(origin + '/runs/' + sessionC.session + '/issue', {
    build: BUILD,
    paths: [gateMount.path],
    visits: [{
      path: '/survey/levels', entry: 'levels', status: 'opened', initial: 'cold', start: 0, finish: 1,
    }],
    timings: timingPayload,
  });
  assert.equal(denied.status, 409);
  const deniedPayload = await denied.json();
  assert.equal(deniedPayload.decision.admitted, false);
  assert.ok(deniedPayload.decision.issues.some(issue =>
    issue.code === 'unread-page' && issue.subject === gateMount.path));

  // Once the mount position itself is opened, the same session issues it alone.
  const admitted = await jsonPost(origin + '/runs/' + sessionC.session + '/issue', {
    build: BUILD,
    paths: [gateMount.path],
    visits: [
      { path: '/survey/levels', entry: 'levels', status: 'opened', initial: 'cold', start: 0, finish: 1 },
      { path: gateMount.path, entry: 'levels', status: 'opened', initial: 'ready', start: 2, finish: 3 },
    ],
    timings: timingPayload,
  });
  assert.equal(admitted.status, 201);
  const admittedBody = await admitted.json();
  assert.deepEqual(admittedBody.edition.navigation.map(page => page.path), [gateMount.path]);
  assert.equal(admittedBody.edition.navigation[0].parent, null);
});

test('desk model applies cataloguer mounts and keeps the selection', async () => {
  const desk = new ReadingDesk(
    { location: { origin: 'http://127.0.0.1:1' }, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} },
    () => {},
  );
  desk.catalogue = document;
  desk.manifest = pristine;
  desk.selection = new ReleaseSelection(pristine.tree, ['/survey/levels']);
  desk.loader = { manifest: pristine };
  desk.timing = { manifest: pristine };
  desk.reader = { manifest: pristine };
  desk.preload = { manifest: pristine };

  const runtimeMount = { path: '/survey/desk-link', source: '/survey/levels', title: 'Desk link', order: 20, description: '' };
  desk.connection = {
    attachMount: async () => ({ mount: runtimeMount, mounts: [runtimeMount] }),
    detachMount: async () => ({ mounts: [] }),
  };

  const link = await desk.attachMount({ path: runtimeMount.path, source: runtimeMount.source });
  assert.equal(link.path, runtimeMount.path);
  assert.equal(desk.manifest.tree.get(runtimeMount.path).mount.source, '/survey/levels');
  for (const collaborator of [desk.loader, desk.timing, desk.reader, desk.preload]) {
    assert.equal(collaborator.manifest, desk.manifest);
  }
  assert.ok(desk.selection.paths.has('/survey/levels'));

  await desk.detachMount(runtimeMount.path);
  assert.throws(() => desk.manifest.tree.get(runtimeMount.path), /Unknown catalogue page/);
  assert.ok(desk.selection.paths.has('/survey/levels'));
});
