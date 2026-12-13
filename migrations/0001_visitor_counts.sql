-- Daily visits per country (one row per UTC day and country code).
CREATE TABLE IF NOT EXISTS daily_country_visits (
  day TEXT NOT NULL,
  country TEXT NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, country)
) WITHOUT ROWID;

-- All-time totals per country, kept alongside so reads stay small.
CREATE TABLE IF NOT EXISTS country_totals (
  country TEXT NOT NULL PRIMARY KEY,
  visits INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
