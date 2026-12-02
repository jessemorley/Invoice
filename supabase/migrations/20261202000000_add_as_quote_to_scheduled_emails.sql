-- A draft invoice can be emailed as a quote: same number, "Quote" wording, never marks it issued.
alter table scheduled_emails add column if not exists as_quote boolean not null default false;
