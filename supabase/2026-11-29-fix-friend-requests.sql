-- Security fix 2026-11-29: forged friend requests could create a friendship the other person never
-- agreed to, which exposed their live location to the attacker.
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste this file > Run.
-- Safe to run more than once. supabase_schema.sql already contains the same changes.

-- 1. Recipients can no longer edit requests directly (they could rewrite who the request came from).
drop policy if exists "Recipient Friend Requests Update" on public.friend_requests;

-- 2. No requests to yourself.
drop policy if exists "Sender Friend Requests Insert" on public.friend_requests;
create policy "Sender Friend Requests Insert"
  on public.friend_requests for insert
  with check (
    auth.uid()::text = from_user_id
    and status = 'pending'
    and (to_user_id is null or to_user_id <> auth.uid()::text)
    and lower(to_username) <> lower(from_username)
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()::text
        and lower(p.username) = lower(public.friend_requests.from_username)
    )
  );

-- 3. Accepting checks the request is still pending and really came from the named sender.
create or replace function public.accept_friend_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid text := auth.uid()::text;
  v_my_username text;
  v_req public.friend_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select username into v_my_username from public.profiles where id = v_uid;
  if v_my_username is null then
    raise exception 'Profile not found';
  end if;

  select * into v_req from public.friend_requests where id = p_request_id for update;
  if not found then
    raise exception 'Friend request not found';
  end if;

  if v_req.to_user_id is distinct from v_uid and lower(v_req.to_username) <> lower(v_my_username) then
    raise exception 'Not authorized to accept this request';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Friend request is no longer pending';
  end if;

  if v_req.from_user_id = v_uid then
    raise exception 'Invalid friend request';
  end if;

  -- The sender must be the real owner of from_username (rows cannot be forged to name someone else).
  if not exists (
    select 1 from public.profiles p
    where p.id = v_req.from_user_id
      and lower(p.username) = lower(v_req.from_username)
  ) then
    raise exception 'Friend request sender does not match';
  end if;

  update public.friend_requests
  set status = 'accepted', to_user_id = v_uid
  where id = p_request_id;

  insert into public.friendships (user_id, friend_id, friend_username)
  values (v_uid, v_req.from_user_id, lower(v_req.from_username))
  on conflict (user_id, friend_username) do update set friend_id = excluded.friend_id;

  insert into public.friendships (user_id, friend_id, friend_username)
  values (v_req.from_user_id, v_uid, lower(v_my_username))
  on conflict (user_id, friend_username) do update set friend_id = excluded.friend_id;
end;
$$;

revoke all on function public.accept_friend_request(uuid) from public;
grant execute on function public.accept_friend_request(uuid) to authenticated;
