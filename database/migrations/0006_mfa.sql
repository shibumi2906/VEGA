ALTER TABLE public.users ADD COLUMN mfa_required boolean NOT NULL DEFAULT false;
CREATE TABLE identity_private.mfa_factors (
 user_id uuid PRIMARY KEY REFERENCES public.users(id),
 encrypted_secret text NOT NULL,
 confirmed_at timestamptz,
 enrollment_expires_at timestamptz NOT NULL,
 last_counter bigint NOT NULL DEFAULT -1
);
CREATE TABLE identity_private.mfa_recovery_codes (
 user_id uuid NOT NULL REFERENCES public.users(id),
 code_digest text NOT NULL CHECK(code_digest ~ '^[a-f0-9]{64}$'),
 consumed_at timestamptz,
 PRIMARY KEY(user_id,code_digest)
);
ALTER TABLE public.auth_sessions ADD COLUMN mfa_verified_at timestamptz;
-- Restricted functions keep encrypted factors and recovery hashes out of ordinary table reads.
CREATE FUNCTION identity_private.mfa_factor(p_user uuid)
RETURNS SETOF identity_private.mfa_factors LANGUAGE sql SECURITY DEFINER
SET search_path=pg_catalog,identity_private AS $$
 SELECT * FROM identity_private.mfa_factors WHERE user_id=p_user FOR UPDATE
$$;
CREATE FUNCTION identity_private.mfa_enroll(p_user uuid,p_secret text,p_expires timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,identity_private AS $$
BEGIN
 INSERT INTO identity_private.mfa_factors(user_id,encrypted_secret,enrollment_expires_at)
 VALUES(p_user,p_secret,p_expires)
 ON CONFLICT(user_id) DO UPDATE SET encrypted_secret=EXCLUDED.encrypted_secret,
 enrollment_expires_at=EXCLUDED.enrollment_expires_at,last_counter=-1
 WHERE mfa_factors.confirmed_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MFA_ALREADY_ENABLED'; END IF;
END $$;
CREATE FUNCTION identity_private.mfa_confirm(p_user uuid,p_counter bigint,p_now timestamptz,p_codes text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,identity_private AS $$
BEGIN
 UPDATE public.users SET mfa_required=true WHERE id=p_user;
 UPDATE identity_private.mfa_factors SET confirmed_at=p_now,last_counter=p_counter WHERE user_id=p_user;
 DELETE FROM identity_private.mfa_recovery_codes WHERE user_id=p_user;
 INSERT INTO identity_private.mfa_recovery_codes(user_id,code_digest) SELECT p_user,unnest(p_codes);
END $$;
CREATE FUNCTION identity_private.mfa_use(p_user uuid,p_counter bigint,p_digest text,p_now timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,identity_private AS $$
BEGIN
 IF p_digest IS NOT NULL THEN
  UPDATE identity_private.mfa_recovery_codes SET consumed_at=p_now
  WHERE user_id=p_user AND code_digest=p_digest AND consumed_at IS NULL;
 ELSE
  UPDATE identity_private.mfa_factors SET last_counter=p_counter
  WHERE user_id=p_user AND confirmed_at IS NOT NULL AND last_counter<p_counter;
 END IF;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION identity_private.mfa_factor(uuid),identity_private.mfa_enroll(uuid,text,timestamptz),identity_private.mfa_confirm(uuid,bigint,timestamptz,text[]),identity_private.mfa_use(uuid,bigint,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity_private.mfa_factor(uuid),identity_private.mfa_enroll(uuid,text,timestamptz),identity_private.mfa_confirm(uuid,bigint,timestamptz,text[]),identity_private.mfa_use(uuid,bigint,text,timestamptz) TO vega_app;
