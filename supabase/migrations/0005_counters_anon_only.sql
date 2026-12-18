-- Phase 5 advisors re-check (28 Nov 2026): the two counters are SECURITY DEFINER on purpose (visitors cannot
-- write any table; these functions add +1 only when the caller knows the worker's secret token). The worker calls
-- them with the publishable (anon) key only, so signed-in accounts do not need them at all.
-- The remaining advisor warning (anon may execute) is intended and accepted: token gate + per-IP limit + Origin check.
revoke execute on function public.record_view(text, text) from authenticated;
revoke execute on function public.record_visit(text) from authenticated;
