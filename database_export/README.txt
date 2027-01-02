Database snapshot exported from the live ILTMC database when this ZIP was generated.
Each file is an Extended JSON (EJSON) array, one per collection.

Restore (run inside the extracted folder, after setting MONGO_URL in .env.local):
  node deploy/restore-database.mjs
The script saves a backup of any existing data first, then replaces each collection.

Manual alternative:
  for f in database_export/*.json; do n=$(basename "$f" .json); [ "$n" = "README" ] || mongoimport --db iltmc --collection "$n" --jsonArray --file "$f"; done
