-- Who approved an equipment entry, and when -- shown on the printable
-- "Equipment Approved Report". Until now Approve only flipped status, so there
-- was no record of which admin signed an entry off.
--
-- Done with a trigger, not in the app, so every screen that approves (Equipment,
-- Foremen, Reports) records it the same way and the name can't be typed in by
-- hand: it is the full_name of whoever is logged in when the status changes.
-- Entries approved before this ran stay blank -- nothing to backfill from.
--
-- Safe to re-run.

ALTER TABLE equipment_entries ADD COLUMN IF NOT EXISTS approved_by TEXT;
ALTER TABLE equipment_entries ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION set_equipment_entry_approver()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'APPROVED' AND OLD.status IS DISTINCT FROM 'APPROVED' THEN
    NEW.approved_at := now();
    NEW.approved_by := COALESCE(
      (SELECT NULLIF(NULLIF(u.full_name, ''), 'New User') FROM users u WHERE u.id = auth.uid()),
      (SELECT u.email FROM users u WHERE u.id = auth.uid()),
      'Admin'
    );
  ELSIF NEW.status IS DISTINCT FROM 'APPROVED' THEN
    -- Rejected or sent back after approval: the old sign-off no longer applies.
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_equipment_entry_approver ON equipment_entries;
CREATE TRIGGER trg_equipment_entry_approver
  BEFORE UPDATE OF status ON equipment_entries
  FOR EACH ROW
  EXECUTE FUNCTION set_equipment_entry_approver();
