# Zarzour Soft: disposable office-isolation test

This draft checks real PostgreSQL row-level policies through local PostgREST. The test runner creates a new password-protected loopback database, synthesizes temporary JWTs for three ordinary fictional identities, and deletes the cluster when done. The `auth.users` and `auth.uid()` fixture reproduces the identity inputs the policies need; it does not test Supabase Auth sign-up, login, refresh, hosted roles or deployed access control.

With `initdb`, `pg_ctl`, `psql`, PostgREST, Node 22+ and curl on your PATH, run from the repo:

```sh
bash scripts/test-soft-office-postgrest.sh
```

Two offices both have DEMO-001. A sees four booked travelers overdue, B sees three due today, and an authenticated user without an office sees nothing. Only A can change A's headcount from four to six. B stays at three. The acceptance test builds each summary and export from the rows returned to that identity. Booking totals are not verified individual return outcomes.

The two `soft_demo_*` tables and synthetic seed are **not production migrations**. This harness never uses a remote database URL. It does not change the existing offline package. Later work must verify real test-account sign-in and permissions in an approved disposable Supabase environment. A future partner-offer feature should publish explicit shared offers separately, not grant membership in another office's private booking register.

Reference: [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).
