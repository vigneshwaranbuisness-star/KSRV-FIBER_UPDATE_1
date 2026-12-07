# KSR FIBER Supabase PostgreSQL schema

This folder contains the initial schema for the new KSR FIBER Supabase project.

## Apply the schema

1. Open the Supabase project for KSR FIBER.
2. Open SQL Editor and create a new query.
3. Copy the complete contents of `schema.sql` into the editor.
4. Review that this is the intended NEW/empty project, then run it once.
5. The final query returns the number of seeded Palla Street customers (expected: 30).

The script creates the initial relational tables and inserts 30 Palla Street customer records. It intentionally leaves monthly amount, due amount, connection date, mobile, email, and address empty/at defaults because those values were not present in the supplied customer list. It also does not create login accounts or passwords.

## Security / application integration

- Do not put the Supabase `service_role` key in frontend/Vite variables or commit it to GitHub.
- The intended design is for the Node.js backend to access Supabase using a server-only secret and enforce the app's existing role and employee-assignment checks.
- RLS is enabled and no browser/anon policies are created. Direct browser table access is therefore not enabled.
- This schema is the database foundation only. The current `server/db.js` and `server/api.js` still use the JSON data model and must be migrated and tested before the app can use these tables.
- Do not deploy until backend migration, auth, payment workflows, and regression tests are complete.
