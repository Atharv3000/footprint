-- Public friend lists, and the dates badges were earned.
-- Run once in the Supabase SQL editor (after 2026-12-13-friend-stats.sql).

-- Badge id -> the day it was earned, e.g. {"walks-10": "2026-11-02T09:12:00.000Z"}. Shown on a friend's preview.
alter table public.profiles add column if not exists badge_dates jsonb default '{}'::jsonb;

-- Everyone a person is friends with. Friend lists are public to signed-in people, so the app can show
-- a friend's friends, who you have in common, and mutual friends on a friend request from someone new.
-- Only the name, colour and photo are returned: no steps, location or activity.
create or replace function public.friends_of(p_username text)
returns table (username text, display_name text, avatar_color text, avatar_url text)
language sql
security definer
set search_path = public
as $$
  select distinct on (lower(f.friend_username))
    f.friend_username, coalesce(p.display_name, f.friend_username), p.avatar_color, p.avatar_url
  from public.profiles owner
  join public.friendships f on f.user_id = owner.id::text
  left join public.profiles p on lower(p.username) = lower(f.friend_username)
  where lower(owner.username) = lower(p_username)
  order by lower(f.friend_username);
$$;

revoke all on function public.friends_of(text) from public;
grant execute on function public.friends_of(text) to authenticated;
