-- Apply after the frontend that signs in without a separate username check.
revoke all on function public.check_username(text) from public, anon, authenticated;
notify pgrst, 'reload schema';
