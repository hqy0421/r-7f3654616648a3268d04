# RouteLoom

RouteLoom packages a local field archive into independently loadable reading pages. The workbench shows which modules each page needs, stages the children of the current branch, and issues a reading edition only after observing delivery and opening the selected pages.

## Run locally on Windows

Use Node.js 22.13 or newer and Chrome or another Chromium browser. The project has no npm dependencies. From this directory in PowerShell run:

```powershell
npm ci
npm run build
npm test
npm run test:browser
npm start
```

Open http://127.0.0.1:4172/ in Chromium. The server binds to loopback. Set `PORT` before starting to choose a different port. The tests require the built tree. The Chromium probe launches a temporary local server and browser profile. It uses installed Chrome by default. Set `CHROMIUM` to the full executable path to use Edge or another Chromium install. The probe writes raw CDP events selected for script responses, Resource Timing entries and the server's request receipts to `.local/chromium-evidence.json`. Set `ROUTELOOM_EVIDENCE` to choose a different output.

## Read and publish a sample edition

1. Open **Survey register** in the catalogue and select **Child imports**. Apply limits or retain two parallel imports, then select **Stage children**. Expand the batch request evidence to compare planned closure sizes with observed browser requests.
2. At **Release desk**, keep **Field archive** selected and select **Level reductions**. Try issuing the edition. The gate holds it until that page is opened, even if its module completed during staging.
3. Open **Level reductions**. Its module comes from the existing import. Follow the parent trail or use browser Back and Forward. In **Network ledger**, check the lifecycle records and the requests for the survey module and its shared math.
4. Issue the same selection at **Release desk**. Download the manifest or open the issued sheet. The published reading room uses the approved directory, including the nearest published parent and only published previous/next pages.
5. Open the **Cataloguing** tab and attach the existing **Level reductions** page (`/survey/levels`) at the mount path `/sources/levels` under the **Sources register** branch (the optional label and order default to the source page). The new position appears in the catalogue with an amber `linked` tag; open it from the **Sources register** branch at `/#/sources/levels`. The breadcrumb shows the Sources path, the mount banner links back to the Survey original, and **Parent** stays inside Sources. At **Release desk**, uncheck **Field archive**, check the linked **Level reductions** row (it carries a `linked` tag instead of the `/survey/levels` path), and issue: the edition is scoped to `/sources/levels` alone. Mounts attached in the desk are session-private and the Cataloguing tab can remove them; declarations placed in the catalogue document survive rebuilds.

The sample is a synthetic catalogue of a June 1932 survey. It includes 18 stations and 24 manuscript slips, with computed traverses, reduced levels, bearings, physical folio coverage and witness concordances. Deep-link to `/#/survey/transects/peg-book` to view the peg plan and its two shared dependencies. A mount attached as in step 5 is reachable directly at `/#/sources/levels`. Reads and releases are held in memory for the current local session.

## Cross-volume mounts (挂接)

A cataloguer can attach an existing catalogue page at a designated position in another volume without copying its module. Mounts are created either from the **Cataloguing** workbench (session-private overlay, see below) or by declaring a `mounts` array in the catalogue document before running `npm run build`. The declaration for the walkthrough's example is:

```json
{
  "mounts": [
    {
      "path": "/sources/levels",
      "source": "/survey/levels",
      "title": "Level reductions",
      "order": 9,
      "description": "Filed at this position in addition to its original place."
    }
  ]
}
```

The alternate key `links` is accepted as a synonym for `mounts`.

A mount is a first-class route at its own path that reuses the source route's `entry` and carries a frozen `mount: { source }` descriptor. `catalog/mounts.mjs` (`MountRegistry`, also re-exported from `catalog/links.mjs`) validates every declaration and produces the merged route rows:

- `path` is a valid absolute catalogue path whose parent branch already exists and which does not collide with a canonical route or an earlier mount.
- `source` must name an original route; a mount cannot point at another mount (one hop only).
- `title` and `order` default to the source route's values.

Because the mount is a real node in `RouteTree`, every catalogue operation keys off the mount path itself: lineage and breadcrumbs follow the mount's own chain (`/` → `/sources` → `/sources/levels`), **Parent** returns to `/sources`, and neighbors, search and reading order include the position. Selection allocation and edition compilation likewise treat the mount path as the selected page, with the nearest selected ancestor in the mount's own lineage as the published parent.

Visit evidence is path-scoped while module bytes are shared:

- `VisitJournal` rows are keyed by the actually opened route path. Opening only `/survey/levels` does not admit `/sources/levels`; opening the mount position is required before an edition containing that mount alone can be issued.
- Both positions resolve to the same content-addressed entry module. `ArchiveLoader` keeps one ready/active entry per module id and the browser ESM cache holds one instance, so opening both positions fetches the entry chunk at most once.
- `ModuleGraph` allocation closes over entry ids and weights the module-id `Set` once. Selecting both positions reports one byte copy; the shared allocation row lists both consuming paths.

The **Cataloguing** tab (`desk/catalog-view.mjs`) lists the current mounts with open-at-each-position and remove actions, and its attach form lists only original pages as sources and existing volume branches as target parents. Mounts created there are session-private overlays: `server/sessions.mjs` rebuilds an `ArchiveManifest` from `{ ...archive.document, mounts }` per session while chunks and assets stay shared from the built archive, and already-issued editions survive mount changes. The HTTP surface is `GET /runs/{session}/mounts`, `POST /runs/{session}/mounts` and `DELETE /runs/{session}/mounts/{encoded-path}`; the same operations are available under `/runs/{session}/links` and responses include both `mounts`/`mount` and `links`/`link` fields. Validation failures answer with 400 and a duplicate or unknown mount path is rejected.

## Entry points and evidence

- `desk/main.mjs` starts the browser workbench, `navigation/lifecycle.mjs` opens a route and `navigation/loader.mjs` calls browser `import()` on the built URL.
- `scripts/build.mjs` emits content-named ESM files and a catalogue manifest under `build/`. The chunk sources use single-line relative static imports to express shared dependencies.
- `server/start.mjs` starts the production loopback entry. Session endpoints under `/runs/{session}/` include `chunks`, `receipts`, `review`, `issue`, `editions`, `mounts` and the `links` alias.
- `catalog/mounts.mjs` validates and registers cross-volume mounts (`catalog/links.mjs` is a naming-compatible re-export with `LinkRegistry`/`normalizeLink` aliases); `catalog/tree.mjs` preserves the mount descriptor and `catalog/manifest.mjs` merges mount rows into the route tree and supports session overlay manifests (`mounts` or `links` declarations).
- `release/admission.mjs` compares readings and paired delivery evidence against the requested edition. `release/reading-room.mjs` consumes the issued manifest.
- Browser timestamps are relative to the navigation time origin. Server request timestamps use the server's monotonic clock. Compare overlaps within one clock. The probe adds a controlled response delay to observe overlap reliably and asserts the corresponding requests on both surfaces.

This local workbench accepts browser timing and visit records from its own client for a single build and reading session. It is intended for operator review on one machine. Session records and editions expire and restarting the server clears them.
