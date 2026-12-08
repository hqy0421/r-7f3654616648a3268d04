import {
  element, heading, note, button, field, routeButton, form, panel,
} from './elements.mjs';

function attachForm(desk, run) {
  const tree = desk.manifest.tree;
  // Only original pages can be the source of a new mount.
  const sources = tree.subtree('/').filter(route => !route.mount && route.path !== '/');
  const sourceSelect = element('select', {
    name: 'source',
    'aria-label': 'Existing page to attach',
    'data-mount-field': 'source',
  });
  for (const route of sources) {
    sourceSelect.append(element('option', {
      value: route.path,
      text: route.title + '  ·  ' + route.path,
    }));
  }
  // The designated position is an existing branch of another volume.
  const positions = tree.subtree('/').filter(route => tree.children(route.path).length > 0);
  const parentSelect = element('select', {
    name: 'parent',
    'aria-label': 'Volume branch to attach into',
    'data-mount-field': 'parent',
  });
  for (const route of positions) {
    parentSelect.append(element('option', {
      value: route.path,
      text: route.title + '  ·  ' + route.path,
    }));
  }
  const pathInput = element('input', {
    name: 'path',
    type: 'text',
    required: '',
    placeholder: '/sources/levels',
    pattern: '/[a-z][a-z0-9-]*(/[a-z][a-z0-9-]*)*',
    title: 'An absolute catalogue path using lowercase letters, digits and hyphens',
    'data-mount-field': 'path',
  });
  const titleInput = element('input', {
    name: 'title',
    type: 'text',
    placeholder: 'Optional label at the new position',
    'data-mount-field': 'title',
  });
  const parentHint = note('The mount path must live under the chosen volume branch. ' +
    'The source page keeps its module; both positions share the same bytes.');
  return panel(
    heading('Attach an existing sheet to another volume', 2),
    form([
      field('Existing page', sourceSelect),
      field('Target volume branch', parentSelect),
      field('Mount path at the position', pathInput),
      field('Mount label (optional)', titleInput),
    ], 'Attach page', data => run(() => desk.attachMount({
      source: String(data.get('source') ?? ''),
      path: String(data.get('path') ?? '').trim(),
      title: String(data.get('title') ?? '').trim(),
    })), { 'data-action': 'attach-mount' }),
    parentHint,
  );
}

function mountList(desk, run) {
  const mounts = desk.manifest.mounts ?? [];
  const open = path => run(() => desk.open(path));
  if (!mounts.length) {
    return panel(heading('Current mounts', 2),
      note('No cross-volume mounts yet. Attach an existing page above and it becomes ' +
        'reachable from both catalogue paths.'));
  }
  const items = mounts.map(mount => element('li', {
    className: 'mount-row',
    'data-mount-row': mount.path,
  },
    element('div', { className: 'mount-paths' },
      element('span', { className: 'mount-path', text: mount.path }),
      element('span', { className: 'mount-arrow', text: '← mounted from' }),
      element('span', { className: 'mount-source', text: mount.source }),
    ),
    element('div', { className: 'mount-actions' },
      routeButton({ path: mount.path, title: 'Open at mount position' }, open),
      routeButton({ path: mount.source, title: 'Open original page' }, open),
      button('Remove mount', () => run(() => desk.detachMount(mount.path)), {
        'data-action': 'detach-mount',
        'data-mount-path': mount.path,
      }),
    ),
  ));
  return panel(
    heading('Current mounts · ' + mounts.length, 2),
    element('ul', { className: 'mount-list' }, items),
    note('Catalogue mounts are part of the built archive. Mounts added in this desk ' +
      'exist for the current reading session and are validated against that session.'),
  );
}

function semanticsPanel() {
  const rules = [
    'Both catalogue positions open the same page and reuse one loaded module.',
    'Each position keeps its own directory path and parent trail; Parent stays in that volume.',
    'Selecting both positions counts the module bytes only once.',
    'A visit to the original position does not admit the mount position.',
    'Opening the mount position lets you issue an edition scoped to that position only.',
  ];
  return panel(
    heading('How mounting behaves', 2),
    element('ul', { className: 'mount-rules' }, rules.map(text => element('li', { text }))),
  );
}

export function catalogView(desk, run) {
  return element('article', {},
    heading('Catalogue mounting desk', 1),
    element('p', {
      className: 'lead',
      text: 'Hang an already catalogued sheet at a designated position in another volume. ' +
        'The sheet is consulted through both catalogues without duplicating its module.',
    }),
    attachForm(desk, run),
    mountList(desk, run),
    semanticsPanel(),
  );
}
