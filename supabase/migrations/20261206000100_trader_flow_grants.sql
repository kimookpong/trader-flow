-- The jobs use the service role; newer projects no longer grant it table access by default.
grant select, insert, update, delete on public.tf_market, public.tf_symbols, public.tf_options to service_role;
