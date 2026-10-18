CREATE OR REPLACE FUNCTION job_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE allowed text[];
BEGIN
 IF OLD.state=NEW.state THEN RETURN NEW;END IF;
 allowed=CASE OLD.state
 WHEN 'queued' THEN ARRAY['policy_check','cancelled','failed']
 WHEN 'policy_check' THEN ARRAY['running','failed','cancelled']
 WHEN 'running' THEN ARRAY['waiting_external','validating','retry_wait','cancel_requested','failed','reconciliation_required']
 WHEN 'waiting_external' THEN ARRAY['running','cancel_requested','reconciliation_required']
 WHEN 'validating' THEN ARRAY['completed','failed','cancel_requested','reconciliation_required']
 WHEN 'waiting_user' THEN ARRAY['cancelled']
 WHEN 'retry_wait' THEN ARRAY['queued','policy_check','cancelled','failed']
 WHEN 'cancel_requested' THEN ARRAY['cancelled']
 WHEN 'failed' THEN ARRAY['queued']
 WHEN 'reconciliation_required' THEN ARRAY['waiting_user','cancel_requested','cancelled']
 ELSE ARRAY[]::text[] END;
 IF NOT NEW.state=ANY(allowed) THEN RAISE EXCEPTION 'Invalid job transition' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
