BEGIN;

CREATE TABLE commercial.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_mode text NOT NULL CHECK (stripe_mode IN ('test','live')),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  session_id text CHECK (session_id IS NULL OR starts_with(session_id, 'cs_' || stripe_mode || '_')),
  payment_intent_id text,
  checkout_state text NOT NULL DEFAULT 'pending' CHECK (checkout_state IN ('pending','failed','expired','paid')),
  paid_at timestamptz,
  fully_refunded boolean NOT NULL DEFAULT false,
  UNIQUE (stripe_mode, id),
  UNIQUE (stripe_mode, session_id),
  UNIQUE (stripe_mode, payment_intent_id)
);
CREATE INDEX orders_user_id_idx ON commercial.orders (user_id);

CREATE TABLE commercial.stripe_events (
  stripe_mode text NOT NULL,
  event_id text NOT NULL,
  order_id uuid NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (stripe_mode, event_id),
  FOREIGN KEY (stripe_mode, order_id) REFERENCES commercial.orders(stripe_mode, id) ON DELETE CASCADE
);
CREATE INDEX stripe_events_order_idx ON commercial.stripe_events(order_id);

CREATE TABLE commercial.disputes (
  stripe_mode text NOT NULL,
  id text NOT NULL,
  order_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('open','won','lost')),
  PRIMARY KEY (stripe_mode, id),
  FOREIGN KEY (stripe_mode, order_id) REFERENCES commercial.orders(stripe_mode, id) ON DELETE CASCADE
);
CREATE INDEX disputes_order_idx ON commercial.disputes(order_id);
ALTER TABLE commercial.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE commercial.stripe_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE commercial.disputes ENABLE ROW LEVEL SECURITY;

-- Service RPCs check the deployment mode independently of Edge secrets.
CREATE FUNCTION commercial.require_payment_mode(p_mode text, p_checkout boolean)
RETURNS void LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM commercial.payment_config config
  WHERE config.mode = p_mode AND config.mode IN ('test','live')
    AND (NOT p_checkout OR config.checkout_enabled)
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'OPOTEST_CHECKOUT_DISABLED' USING ERRCODE = '42501'; END IF;
END;
$$;

CREATE FUNCTION public.prepare_premium_checkout(p_mode text, p_user_id uuid)
RETURNS TABLE (order_id uuid, created_at timestamptz, session_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  item commercial.orders%ROWTYPE;
BEGIN
  PERFORM commercial.require_payment_mode(p_mode, true);
  PERFORM commercial.lock_user(p_user_id);
  IF NOT EXISTS (SELECT 1 FROM public.user_oppositions m
    WHERE m.user_id = p_user_id AND commercial.is_commercial(m.opposition_id)) THEN
    RAISE EXCEPTION 'OPOTEST_AUXILIAR_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM commercial.active_access(p_user_id, statement_timestamp()) a WHERE a.source = 'stripe') THEN
    RAISE EXCEPTION 'OPOTEST_PREMIUM_ACTIVE' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM commercial.orders o JOIN commercial.disputes d ON d.order_id = o.id
    WHERE o.user_id = p_user_id AND o.stripe_mode = p_mode AND d.state = 'open') THEN
    RAISE EXCEPTION 'OPOTEST_DISPUTE_OPEN' USING ERRCODE = '22023';
  END IF;
  SELECT o.* INTO item FROM commercial.orders o WHERE o.user_id = p_user_id
    AND o.stripe_mode = p_mode AND o.checkout_state = 'pending' ORDER BY o.created_at DESC LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO commercial.orders (user_id, stripe_mode) VALUES (p_user_id, p_mode) RETURNING * INTO item;
  END IF;
  RETURN QUERY SELECT item.id, item.created_at, item.session_id;
END;
$$;

CREATE FUNCTION public.bind_premium_checkout(p_mode text, p_user_id uuid, p_order_id uuid, p_session_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM commercial.require_payment_mode(p_mode, false);
  PERFORM commercial.lock_user(p_user_id);
  IF p_session_id IS NULL OR NOT starts_with(p_session_id, 'cs_' || p_mode || '_') THEN
    RAISE EXCEPTION 'Checkout mode mismatch' USING ERRCODE = '22023';
  END IF;
  UPDATE commercial.orders SET session_id = p_session_id
  WHERE id = p_order_id AND user_id = p_user_id AND stripe_mode = p_mode AND (session_id IS NULL OR session_id = p_session_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown or mismatched checkout'; END IF;
END;
$$;

CREATE FUNCTION public.apply_premium_stripe_event(
  p_mode text, p_event_id text, p_order_id uuid, p_user_id uuid, p_signal text,
  p_session_id text DEFAULT NULL, p_payment_intent_id text DEFAULT NULL, p_dispute_id text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  item commercial.orders%ROWTYPE;
  moment timestamptz := statement_timestamp();
  disabled boolean;
BEGIN
  PERFORM commercial.require_payment_mode(p_mode, false);
  PERFORM commercial.lock_user(p_user_id);
  SELECT * INTO item FROM commercial.orders WHERE id = p_order_id AND user_id = p_user_id AND stripe_mode = p_mode FOR UPDATE;
  IF NOT FOUND OR (item.session_id IS NOT NULL AND p_session_id IS NOT NULL AND item.session_id <> p_session_id)
    OR (p_session_id IS NOT NULL AND NOT starts_with(p_session_id, 'cs_' || p_mode || '_'))
    OR (item.payment_intent_id IS NOT NULL AND p_payment_intent_id IS NOT NULL
      AND item.payment_intent_id <> p_payment_intent_id) THEN
    RAISE EXCEPTION 'Unknown or mismatched Stripe order';
  END IF;
  IF p_signal IS NULL OR p_signal NOT IN ('paid','failed','expired','refunded','dispute_open','dispute_won','dispute_lost') THEN
    RAISE EXCEPTION 'Invalid Stripe signal' USING ERRCODE = '22023';
  END IF;
  IF (p_signal = 'paid' AND (p_session_id IS NULL OR p_payment_intent_id IS NULL))
    OR (p_signal IN ('failed','expired') AND p_session_id IS NULL)
    OR (p_signal LIKE 'dispute_%' AND (p_dispute_id IS NULL OR p_payment_intent_id IS NULL))
    OR (p_signal = 'refunded' AND p_payment_intent_id IS NULL) THEN
    RAISE EXCEPTION 'Incomplete Stripe event' USING ERRCODE = '22023';
  END IF;

  INSERT INTO commercial.stripe_events(stripe_mode, event_id, order_id) VALUES (p_mode, p_event_id, item.id)
    ON CONFLICT (stripe_mode, event_id) DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE commercial.orders SET
    session_id = COALESCE(session_id, p_session_id),
    payment_intent_id = COALESCE(payment_intent_id, p_payment_intent_id),
    checkout_state = CASE
      WHEN checkout_state = 'paid' OR p_signal = 'paid' THEN 'paid'
      WHEN p_signal IN ('failed','expired') THEN p_signal
      ELSE checkout_state END,
    paid_at = CASE WHEN p_signal = 'paid' THEN COALESCE(paid_at, moment) ELSE paid_at END,
    fully_refunded = fully_refunded OR p_signal = 'refunded'
  WHERE id = item.id RETURNING * INTO item;

  IF p_signal LIKE 'dispute_%' THEN
    INSERT INTO commercial.disputes AS prior(stripe_mode, id, order_id, state)
    VALUES (p_mode, p_dispute_id, item.id, substring(p_signal FROM 9))
    ON CONFLICT (stripe_mode, id) DO UPDATE SET state = EXCLUDED.state
      WHERE prior.order_id = EXCLUDED.order_id AND prior.state = 'open';
  END IF;

  IF item.paid_at IS NOT NULL THEN
    disabled := item.fully_refunded OR EXISTS (
      SELECT 1 FROM commercial.disputes WHERE order_id = item.id AND stripe_mode = p_mode AND state IN ('open','lost')
    );
    INSERT INTO commercial.access_grants AS grant_row (source, reference, user_id, starts_at, expires_at, revoked_at, stripe_mode)
    VALUES ('stripe', item.id::text, item.user_id, item.paid_at, item.paid_at + interval '2160 hours',
      CASE WHEN disabled THEN moment END, p_mode)
    ON CONFLICT (source, reference) DO UPDATE SET revoked_at =
      CASE WHEN disabled THEN COALESCE(grant_row.revoked_at, moment) END;
  END IF;
END;
$$;

CREATE FUNCTION public.get_my_checkout_status(p_order_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT CASE
    WHEN o.fully_refunded THEN 'refunded'
    WHEN EXISTS (SELECT 1 FROM commercial.disputes d WHERE d.order_id = o.id AND d.stripe_mode = o.stripe_mode AND d.state IN ('open','lost')) THEN 'disputed'
    ELSE o.checkout_state END
  FROM commercial.orders o JOIN commercial.payment_config config ON config.mode = o.stripe_mode
  WHERE o.id = p_order_id AND o.user_id = auth.uid()
$$;

REVOKE ALL ON FUNCTION public.prepare_premium_checkout(text, uuid),
  public.bind_premium_checkout(text, uuid, uuid, text),
  public.apply_premium_stripe_event(text, text, uuid, uuid, text, text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_premium_checkout(text, uuid),
  public.bind_premium_checkout(text, uuid, uuid, text),
  public.apply_premium_stripe_event(text, text, uuid, uuid, text, text, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.get_my_checkout_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_checkout_status(uuid) TO authenticated;

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA commercial FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA commercial FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
