-- Buzzer Quiz question pool. Run this once against the Supabase project (SQL editor, or `supabase db push`).

create table if not exists questions (
  id bigint generated always as identity primary key,
  category text not null,
  question text not null,
  answers jsonb not null,           -- exactly 4 strings, e.g. ["a","b","c","d"]
  correct_index smallint not null check (correct_index between 0 and 3),
  difficulty smallint not null default 2 check (difficulty between 1 and 3),
  type text not null default 'historical' check (type in ('historical', 'current')),
  value integer,                     -- only used by rounds like Big Points; null elsewhere
  source_date date,                  -- for 'current' questions: the news/event date it's drawn from
  image_query text,                  -- a short, Wikipedia-article-like subject name (e.g. "Harrison Ford") the
                                      -- client looks up at display time via Wikipedia's summary API for a photo;
                                      -- null if the question has no clear single visual subject
  video_id text,                     -- YouTube video ID for video-round questions; null for every other question
  video_start_seconds integer not null default 0, -- where to start playback (seconds) for this question's clip
  geo_country_iso text,              -- numeric ISO 3166-1 code (matches assets/world-countries.json "iso") for
                                      -- geography-round questions; null for every other question
  geo_country_name text,             -- country display name, denormalized for convenience/debugging; null elsewhere
  created_at timestamptz not null default now(),
  times_used integer not null default 0,
  last_used_at timestamptz
);

create index if not exists questions_category_last_used_idx on questions (category, last_used_at nulls first);

-- A unique-ish guard against exact duplicates (the generation workflow does its own similarity check too).
create unique index if not exists questions_text_unique on questions (category, question);

-- Row Level Security: the game only ever needs to SELECT and PATCH last_used_at/times_used with the anon key.
alter table questions enable row level security;

create policy "anon can read questions" on questions
  for select to anon using (true);

create policy "anon can mark questions used" on questions
  for update to anon using (true) with check (true);
-- Inserts (new generated questions) go through the service-role key in the GitHub Action only —
-- there is deliberately no insert policy for the anon key.

-- Migration history (for a table created before a given column existed — a fresh `create table` above
-- already includes everything, so these are only needed against an already-deployed table):
--   add_video_question_fields: video_id, video_start_seconds (both already included above)
--   add_geo_question_fields: geo_country_iso, geo_country_name (both already included above)
-- alter table questions
--   add column if not exists video_id text,
--   add column if not exists video_start_seconds integer not null default 0;
-- alter table questions
--   add column if not exists geo_country_iso text,
--   add column if not exists geo_country_name text;
