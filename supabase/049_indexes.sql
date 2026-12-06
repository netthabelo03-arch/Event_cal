-- 049: indexes for the links between tables that had none (performance review, Dec 2026).
-- Without them the database reads a whole table to follow a link, which is
-- unnoticeable with tens of rows and slow with tens of thousands.
-- Safe to run more than once. Changes no data and no rules.

create index if not exists tickets_ticket_type_idx on public.tickets (ticket_type_id);
create index if not exists tickets_order_idx on public.tickets (order_id);
create index if not exists tickets_checked_in_device_idx on public.tickets (checked_in_device) where checked_in_device is not null;
create index if not exists order_items_ticket_type_idx on public.order_items (ticket_type_id);
create index if not exists boosts_host_idx on public.boosts (host_id);
create index if not exists artist_listens_listener_idx on public.artist_listens (listener_id);
create index if not exists event_end_requests_decided_by_idx on public.event_end_requests (decided_by) where decided_by is not null;
create index if not exists admin_tasks_done_by_idx on public.admin_tasks (done_by) where done_by is not null;
create index if not exists admin_costs_created_by_idx on public.admin_costs (created_by);
