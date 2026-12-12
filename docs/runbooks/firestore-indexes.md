# Firestore indexes (project johnb-2025)
`firestore.indexes.json` declares what voiceai needs. The same project also hosts
another product (~118 live composite indexes: leads, pipeline, prospects,
clients, ...) that is NOT in this file.

## Never prune

Do NOT run `firebase deploy --only firestore:indexes --force`. `--force` deletes
every live index missing from the file, which removes the other product's
indexes (and voiceai's vector indexes if they ever drift out of the file).
Without `--force` it only prompts; answer no.

## Diff live vs declared (read-only)

```bash
gcloud firestore indexes composite list --project=johnb-2025 --format=json > /tmp/live.json
# declared, not live = queries fail FAILED_PRECONDITION (or index still CREATING)
# live, not declared = the other product's, or voiceai drift (grep src/ for the collection)
```

Compare (collectionGroup from `name`, queryScope, fields); ignore the trailing
`__name__` field and `density`. `state` must be `READY`, not `CREATING`.

## Apply one declared index

`npx tsx scripts/firestore/check-indexes.ts --database '<db>' --print-create` prints this
command for every declared index the database lacks (it runs nothing). Run them one at a
time, wait for `READY`, then re-run the check.

```bash
gcloud firestore indexes composite create --project=johnb-2025 \
  --collection-group=family_checkin_calls --query-scope=COLLECTION \
  --field-config=field-path=scheduleId,order=ascending \
  --field-config=field-path=callStartedAt,order=descending
```

Vector index: `--field-config=field-path=embedding,vector-config='{"dimension":768,"flat":"{}"}'`.
Field exemptions (`fieldOverrides` with `"indexes": []`):
`gcloud firestore indexes fields update <field> --collection-group=<name> --disable-indexes --project=johnb-2025`.

## After an index deploy, per database

CI reads the checked-in listings and cannot see the database. A declared index that
never deployed fails every query that needs it (#4609: 12 in prod, a week of errors).

1. Run the deploy for the database (`firebase deploy --only firestore:<db>`, no `--force`;
   answer no to deletions) or create the index with gcloud as above.
2. Wait until each new index is `READY`, then refresh the listing (read-only):
   `pnpm tsx scripts/ci/firestore-indexes-drift.ts --live --write-fixture --database '<db>'`.
3. Commit the refreshed `scripts/ci/fixtures/firestore-indexes/<db>/` files and delete the
   matching entries from `PENDING_INDEXES` in `scripts/ci/firestore-indexes-drift.ts`.
   CI fails on a declared index that is neither in the listing nor pending, and on a pending
   entry that is live.
4. A flag that reads a new index lists in its flip checklist: "index READY in <db>"
   (its entry is gone from `PENDING_INDEXES`).

## Rules of thumb

- Declare the collection name the code queries (grep `.collection('x')` / `collectionGroup('x')`).
- Removing a declaration never deletes the live index; only `--force` or `gcloud ... delete` does.
- `src/tests/firestore-indexes-file.test.ts` guards vector indexes and name drift.
