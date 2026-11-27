-- Apply manually after 001 and 002. No backfill or change to public entries.
BEGIN;
SET LOCAL search_path=pg_catalog;
ALTER TABLE "velo-leaderboard".qr_signed_claims
 ADD COLUMN IF NOT EXISTS rules_accepted boolean,
 ADD COLUMN IF NOT EXISTS data_consent boolean,
 ADD COLUMN IF NOT EXISTS legal_bundle text,
 ADD COLUMN IF NOT EXISTS rules_version text,
 ADD COLUMN IF NOT EXISTS privacy_version text,
 ADD COLUMN IF NOT EXISTS protection_version text,
 ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
DO $shape$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='"velo-leaderboard".qr_signed_claims'::regclass AND conname='qr_claim_legal_proof_check') THEN
  ALTER TABLE "velo-leaderboard".qr_signed_claims ADD CONSTRAINT qr_claim_legal_proof_check CHECK (
   (rules_accepted IS NULL AND data_consent IS NULL AND legal_bundle IS NULL AND rules_version IS NULL AND privacy_version IS NULL AND protection_version IS NULL AND confirmed_at IS NULL)
   OR ((rules_accepted IS TRUE AND data_consent IS TRUE AND legal_bundle ~ '^[0-9a-f]{64}$' AND rules_version ~ '^[0-9a-f]{64}$'
         AND privacy_version ~ '^[0-9a-f]{64}$' AND protection_version ~ '^[0-9a-f]{64}$' AND confirmed_at IS NOT NULL) IS TRUE)
  );
 END IF;
END $shape$;
CREATE OR REPLACE FUNCTION "velo-leaderboard".qr_v3_submit_with_legal(r uuid,k text,d uuid,e text,n text,t integer,a bigint,s text,h text,em text,ph text,b text,rv text,pv text,dv text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $claim$
DECLARE already_saved boolean; outcome text;
BEGIN
 IF (b ~ '^[0-9a-f]{64}$' AND rv ~ '^[0-9a-f]{64}$' AND pv ~ '^[0-9a-f]{64}$' AND dv ~ '^[0-9a-f]{64}$') IS NOT TRUE THEN RETURN 'rejected'; END IF;
 -- Match the existing writer's lock order before checking whether this is a first claim.
 PERFORM pg_advisory_xact_lock_shared(172318,1);
 PERFORM 1 FROM "velo-leaderboard".qr_device_keys WHERE kid=k FOR SHARE;
 PERFORM pg_advisory_xact_lock(hashtextextended(r::text,0));
 SELECT EXISTS(SELECT FROM "velo-leaderboard".qr_signed_claims WHERE run_id=r) INTO already_saved;
 outcome := "velo-leaderboard".qr_v2_submit(r,k,d,e,n,t,a,s,h,em,ph);
 IF outcome='saved' AND NOT already_saved THEN
  UPDATE "velo-leaderboard".qr_signed_claims SET rules_accepted=true,data_consent=true,legal_bundle=b,
   rules_version=rv,privacy_version=pv,protection_version=dv,confirmed_at=clock_timestamp()
   WHERE run_id=r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Consent record missing'; END IF;
 END IF;
 RETURN outcome;
END $claim$;
CREATE OR REPLACE FUNCTION alpine_qr_api.submit_with_legal(r uuid,k text,d uuid,e text,n text,t integer,a bigint,s text,h text,em text,ph text,b text,rv text,pv text,dv text)
RETURNS text LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $rpc$
 SELECT "velo-leaderboard".qr_v3_submit_with_legal(r,k,d,e,n,t,a,s,h,em,ph,b,rv,pv,dv)
$rpc$;
DO $acl$
DECLARE f record; who text;
BEGIN
 FOR f IN SELECT p.oid::regprocedure AS sig,p.proowner,p.proacl,p.pronamespace FROM pg_proc p
 WHERE p.oid IN (
 '"velo-leaderboard".qr_v3_submit_with_legal(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text)'::regprocedure,
 'alpine_qr_api.submit_with_legal(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text)'::regprocedure
 ) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',f.sig);
  FOR who IN SELECT DISTINCT pg_get_userbyid(a.grantee) FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a WHERE a.grantee<>0 AND a.grantee<>f.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I',f.sig,who);
  END LOOP;
 END LOOP;
END $acl$;
GRANT EXECUTE ON FUNCTION "velo-leaderboard".qr_v3_submit_with_legal(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text) TO qr_api_owner;
GRANT CREATE ON SCHEMA alpine_qr_api TO qr_api_owner;
ALTER FUNCTION alpine_qr_api.submit_with_legal(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text) OWNER TO qr_api_owner;
REVOKE CREATE ON SCHEMA alpine_qr_api FROM qr_api_owner;
GRANT EXECUTE ON FUNCTION alpine_qr_api.submit_with_legal(uuid,text,uuid,text,text,integer,bigint,text,text,text,text,text,text,text,text) TO service_role;
DO $verify$
DECLARE who text; f record;
BEGIN
 FOREACH who IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=who) THEN
   FOR f IN SELECT oid FROM pg_proc WHERE (pronamespace='alpine_qr_api'::regnamespace AND proname='submit_with_legal') OR (pronamespace='"velo-leaderboard"'::regnamespace AND proname='qr_v3_submit_with_legal') LOOP
    IF has_function_privilege(who,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected legal RPC grant for %',who; END IF;
   END LOOP;
  END IF;
 END LOOP;
END $verify$;
COMMIT;
