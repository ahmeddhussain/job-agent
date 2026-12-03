-- D55: a post sent from the browser add-on keeps the link to the post itself, so the job
-- card can open it (to message the poster, or to comment as the post asks).
ALTER TABLE raw_items ADD COLUMN url TEXT;
