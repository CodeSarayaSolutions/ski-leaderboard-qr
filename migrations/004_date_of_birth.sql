-- Apply manually after 003, before deploying the DOB-enabled app.
BEGIN;
SET LOCAL search_path=pg_catalog;
DO $prereq$ BEGIN
 IF to_regprocedure('"velo-leaderboard".qr_v3_submit_with_legal(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text)') IS NULL
 OR to_regprocedure('alpine_qr_api.submit_with_legal(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text)') IS NULL THEN
  RAISE EXCEPTION 'Apply and verify migration 003 before migration 004';
 END IF;
END $prereq$;
ALTER TABLE "velo-leaderboard".qr_signed_claims ADD COLUMN IF NOT EXISTS date_of_birth date;

CREATE OR REPLACE FUNCTION "velo-leaderboard".qr_v4_submit_with_dob(
 r uuid,k text,d uuid,e text,n text,t integer,a bigint,s text,h text,em text,ph text,b text,rv text,pv text,dv text,dob date)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $claim$
DECLARE already_saved boolean; outcome text;
BEGIN
 IF a IS NULL OR a<0 OR a>(extract(epoch FROM clock_timestamp())*1000)::bigint+120000
 OR dob IS NULL OR NOT isfinite(dob) OR dob<'0001-01-01'::date OR dob>'9999-12-31'::date THEN RETURN 'rejected'; END IF;
 -- Eligibility as of the local calendar date of the signed finish.
 IF (dob+interval '18 years')::date > (to_timestamp(a/1000.0) AT TIME ZONE 'Europe/Sarajevo')::date THEN RETURN 'rejected'; END IF;
 PERFORM pg_advisory_xact_lock_shared(172318,1);
 PERFORM 1 FROM "velo-leaderboard".qr_device_keys WHERE kid=k FOR SHARE;
 PERFORM pg_advisory_xact_lock(hashtextextended(r::text,0));
 SELECT EXISTS(SELECT FROM "velo-leaderboard".qr_signed_claims WHERE run_id=r) INTO already_saved;
 outcome := "velo-leaderboard".qr_v3_submit_with_legal(r,k,d,e,n,t,a,s,h,em,ph,b,rv,pv,dv);
 IF outcome='saved' AND NOT already_saved THEN
  UPDATE "velo-leaderboard".qr_signed_claims SET date_of_birth=dob WHERE run_id=r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Claim record missing'; END IF;
 END IF;
 RETURN outcome;
END $claim$;

CREATE OR REPLACE FUNCTION alpine_qr_api.submit_with_dob(
 r uuid,k text,d uuid,e text,n text,t integer,a bigint,s text,h text,em text,ph text,b text,rv text,pv text,dv text,dob date)
RETURNS text LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $rpc$
 SELECT "velo-leaderboard".qr_v4_submit_with_dob(r,k,d,e,n,t,a,s,h,em,ph,b,rv,pv,dv,dob)
$rpc$;

-- Use the same ordering and pagination as the previous private admin RPC.
CREATE OR REPLACE FUNCTION alpine_qr_api.list_scores_with_dob(skip integer,take integer)
RETURNS TABLE(run_id uuid,entry_id uuid,participant_name text,time_ms integer,completed_at_ms bigint,
 entry_date date,email text,phone_number text,date_of_birth date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $scores$
 SELECT q.run_id,q.entry_id,q.participant_name,q.time_ms,q.completed_at_ms,
  (to_timestamp(q.completed_at_ms/1000.0) AT TIME ZONE 'UTC')::date,q.email,q.phone_number,q.date_of_birth
 FROM "velo-leaderboard".qr_signed_claims q
 ORDER BY q.time_ms,q.completed_at_ms,q.run_id OFFSET greatest(0,skip) LIMIT least(50,greatest(1,take))
$scores$;

DO $acl$
DECLARE f record; who text;
BEGIN
 FOR f IN SELECT oid::regprocedure AS sig,proowner,proacl FROM pg_proc WHERE oid IN (
  '"velo-leaderboard".qr_v4_submit_with_dob(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text,date)'::regprocedure,
  'alpine_qr_api.submit_with_dob(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text,date)'::regprocedure,
  'alpine_qr_api.list_scores_with_dob(integer,integer)'::regprocedure
 ) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',f.sig);
  FOR who IN SELECT DISTINCT pg_get_userbyid(a.grantee)
   FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a WHERE a.grantee<>0 AND a.grantee<>f.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I',f.sig,who);
  END LOOP;
 END LOOP;
END $acl$;
GRANT EXECUTE ON FUNCTION "velo-leaderboard".qr_v4_submit_with_dob(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text,date) TO qr_api_owner;
GRANT CREATE ON SCHEMA alpine_qr_api TO qr_api_owner;
ALTER FUNCTION alpine_qr_api.submit_with_dob(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text,date) OWNER TO qr_api_owner;
REVOKE CREATE ON SCHEMA alpine_qr_api FROM qr_api_owner;
GRANT EXECUTE ON FUNCTION alpine_qr_api.submit_with_dob(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text,date),
 alpine_qr_api.list_scores_with_dob(integer,integer) TO service_role;

DO $verify$
DECLARE who text; f record;
BEGIN
 FOREACH who IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=who) THEN
   IF has_column_privilege(who,'"velo-leaderboard".qr_signed_claims','date_of_birth','SELECT') THEN RAISE EXCEPTION 'Unexpected DOB grant for %',who; END IF;
   FOR f IN SELECT oid FROM pg_proc WHERE
    (pronamespace='alpine_qr_api'::regnamespace AND proname IN ('submit_with_dob','list_scores_with_dob')) OR
    (pronamespace='"velo-leaderboard"'::regnamespace AND proname='qr_v4_submit_with_dob')
   LOOP
    IF has_function_privilege(who,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected DOB RPC grant for %',who; END IF;
   END LOOP;
  END IF;
 END LOOP;
END $verify$;
NOTIFY pgrst, 'reload schema';
COMMIT;
