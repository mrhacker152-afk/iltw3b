# Conventions

## Guards (added after a mistake repeated)
- Report a test, build or fix as passing only after running it in the same task; quote the command and its result, and write "Not verified:" otherwise.
- Never report success while a current check fails; name the failing check in the final message.

## Running and testing
- The preview server reads runtime config from `.env.local` (gitignored): `MONGO_URL=mongodb://127.0.0.1:27017` and `DB_NAME=iltmc`.
- Run tests with the preview server up and serially: `node --test --test-concurrency=1 tests/*.test.mjs`. The four test files share MongoDB collections, so parallel execution can race on download counts; `tests/download.test.mjs` passes alone.
- `database_export/` holds the EJSON snapshot; restore it into local MongoDB with `node deploy/restore-database.mjs`.
- Page loads create temporary `captchas` records, so rerun the database restore before comparing the live database with the snapshot.
- Before calling UI work done, render it in the browser at 390px and 1280px and check overflow, clipped text, overlap and contrast.
