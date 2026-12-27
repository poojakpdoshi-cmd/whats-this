create table members (id uuid primary key, name text, email text);

create table teas (id int primary key, name text);
alter table teas enable row level security;
create policy "Everyone sees the teas" on teas for select using (true);
