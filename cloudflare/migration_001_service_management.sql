-- Migration: adds `description` and `active` columns to an existing services table
-- without dropping any data. Safe to run once on a database that was set up
-- with the original schema.sql (the one without these columns).
--
-- Run with:
--   wrangler d1 execute aveline-rose-db --remote --file=./migration_001_service_management.sql
--
-- If you're setting up the database for the very first time, you don't need
-- this file — just run schema.sql, which already includes these columns.

ALTER TABLE services ADD COLUMN description TEXT DEFAULT '';
ALTER TABLE services ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
