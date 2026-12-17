-- Undo 005_staff_directory.sql: removes the function. The website then shows the
-- name typed on the phone instead of the login's name.
drop function if exists public.staff_directory();
