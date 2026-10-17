# Admin queries

Read-only. Run these in the SQL editor. They do not change balances.

## Incentives pool

```sql
select balance_pc from public.incentives_pool_balance;

select source, amount_pc, match_id, week_start, note, created_at
from public.incentives_pool
order by created_at desc
limit 50;
```

## Referral events for one referrer

Replace the handle before running.

```sql
select event.created_at,
       event.match_id,
       event.winner_collected_pc,
       event.referral_share_pc,
       referred.handle as referred_handle
from public.referral_events as event
join public.profiles as referrer on referrer.id = event.referrer_user_id
join public.profiles as referred on referred.id = event.referred_user_id
where referrer.handle = 'staging.player1'
order by event.created_at desc;
```
