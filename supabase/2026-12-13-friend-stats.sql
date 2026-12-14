-- Friend previews: all-time totals on profiles, and a safe way to ask who two friends have in common.
-- Run once in the Supabase SQL editor.

alter table public.profiles add column if not exists total_steps bigint default 0 check (total_steps >= 0);
alter table public.profiles add column if not exists total_distance_m bigint default 0 check (total_distance_m >= 0);
alter table public.profiles add column if not exists total_walks integer default 0 check (total_walks >= 0);

-- People who are friends with both the caller and p_friend_username.
-- Only answers when the caller really is friends with that person, so it can't be used to read a stranger's friend list.
create or replace function public.mutual_friends(p_friend_username text)
returns table (username text)
language sql
security definer
set search_path = public
as $$
  select mine.friend_username
  from public.friendships mine
  join public.friendships link
    on link.user_id = auth.uid()::text and lower(link.friend_username) = lower(p_friend_username)
  join public.friendships theirs
    on theirs.user_id = link.friend_id and lower(theirs.friend_username) = lower(mine.friend_username)
  where mine.user_id = auth.uid()::text
    and lower(mine.friend_username) <> lower(p_friend_username);
$$;

revoke all on function public.mutual_friends(text) from public;
grant execute on function public.mutual_friends(text) to authenticated;
