# Modeling

Read this before the first write of a change that adds or renames a domain concept, a route or API resource, a table or schema, or a top-level folder.

- **One name per concept**, the users' word, the same in code, routes, tables, folders and copy: Application, not job or opportunity. A `Job` type beside `Application` is a defect. Ask which meaning an overloaded word has ("contact": the person, or the last time you reached them?), and say when a stated rule and the code disagree.
- **Contexts:** when a word means two things in two areas, give each its own model and map between them. Most apps have one.
- **State:** one union per lifecycle (`'applied' | 'interviewing' | 'offer' | 'rejected' | 'withdrawn'`), never booleans like `isRejected` or a free-text status. Parse input at the boundary into dates, money, ids and enums, and pass those inward; never re-check raw strings deeper in. One source of truth; a cached copy has one owner.
- **Rules live with the model**, not in route handlers, components or `utils/`. The layer above coordinates; the model decides.
- **Routes and resources** use the glossary's nouns, nested by ownership with one parent each and no cycles: `/applications/:id/interviews/:interviewId/reminders`. Standard verbs, and a custom action named as a verb. `/api/getBoardData` and `/api/updateStuff` are defects; the API shape is not the table shape. State a person would share or reload into (filters, sort, page, the open tab) lives in the URL, typed at the route. A moved URL keeps a redirect; solo-build's routing checks cover links and cold starts.
- **Layout:** top-level folders name features or contexts (`applications/`, `interviews/`, `reminders/`), each holding its UI, API, model and tests. No `controllers/`, `services/`, `helpers/` or `utils/` at the top. Code moves to a shared folder only when a second context uses it. Domain code stays outside the framework's routing folder and runs in tests without the server or database.
- **Modules** earn their place with a small interface over a lot of behavior; if deleting it only moves its complexity to the callers, it goes. A seam needs two adapters, usually the real one and a test one. Test through the interface.
- **Decision records** only for a choice that is hard to reverse, would surprise someone later and was a real trade-off.

Create files only when first needed: `docs/domain.md` (each term, its definition, the words to avoid and its code names, written the moment it's settled, no implementation detail), `docs/domain/<context>.md` only when a word means different things in two areas, and `docs/decisions/NNNN-<slug>.md`.
