-- Give the server role (service_role) access to the app's tables.
--
-- Newer Supabase projects don't automatically grant the Data API roles access
-- to tables created by migrations ("auto-expose new tables" off). The app's
-- own roles get explicit grants in 20261201000200_security.sql, but
-- service_role – used only on Supabase's servers by the admin-users function
-- and the optional backup scripts – had none there, so the invite function
-- got "permission denied" (403) reading profiles. service_role bypasses RLS
-- by design and its key never reaches the browser.

grant usage on schema public to service_role;
grant all privileges on all tables    in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions        in schema public to service_role;

-- Tables, sequences and functions added by later migrations get the same.
alter default privileges in schema public grant all privileges on tables    to service_role;
alter default privileges in schema public grant all privileges on sequences to service_role;
alter default privileges in schema public grant execute on functions        to service_role;
