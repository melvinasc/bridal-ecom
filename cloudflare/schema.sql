-- Aveline Rose booking system schema
-- Run with: wrangler d1 execute aveline-rose-db --remote --file=./schema.sql

DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS time_slots;
DROP TABLE IF EXISTS services;

CREATE TABLE services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  duration_minutes INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  deposit_cents INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE time_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id INTEGER NOT NULL REFERENCES services(id),
  date TEXT NOT NULL,          -- 'YYYY-MM-DD'
  start_time TEXT NOT NULL,    -- 'HH:MM' 24hr
  status TEXT NOT NULL DEFAULT 'open', -- open | held | booked
  held_at TEXT,                -- timestamp when held, for expiry cleanup
  UNIQUE(service_id, date, start_time)
);

CREATE TABLE bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slot_id INTEGER NOT NULL REFERENCES time_slots(id),
  service_id INTEGER NOT NULL REFERENCES services(id),
  client_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed | cancelled | expired
  deposit_paid INTEGER NOT NULL DEFAULT 0,
  stripe_session_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed services (edit prices/durations to match your real offering,
-- or just add/edit them later from the admin.html page instead)
INSERT INTO services (name, description, duration_minutes, price_cents, deposit_cents) VALUES
  ('Bridal makeup', 'Full consultation and trial, wedding-day application, touch-up kit included.', 120, 28000, 10000),
  ('Bridal party / group glam', 'On-location styling for bridesmaids, mothers, and guests, scheduled to the minute.', 90, 15000, 5000),
  ('Formal & events makeup', 'Soft glam or full glam for races, formals, and special occasions.', 60, 13000, 5000),
  ('Hairstyling', 'Structured waves, glam curls, sleek finishes, and upstyles.', 60, 11000, 4000),
  ('1:1 makeup lesson', 'A personalised session on your own features, products, and everyday routine.', 90, 20000, 8000);
