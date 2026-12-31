-- Run with lean +leanprover/lean4:v4.36.0 AgentAuthPolicy.lean
-- Model of authorizeAgentAuth after decoding. The schema checks (including URL parsing)
-- are abstract inputs. This proof does not verify the TypeScript compiler or parser.
namespace AgentAuthPolicy

inductive Field where
  | username | password | totp | email_otp | passkey
  deriving DecidableEq

structure Request where
  projectId : String
  account : String
  origin : String
  field : Field

structure Grant where
  projectId : String
  account : String
  origin : String
  fields : List Field
  expiresAt : Nat

def authorize (valid : Bool) (grants : List Grant) (request : Request) (now : Nat) : Bool :=
  valid && grants.any fun g =>
    g.projectId == request.projectId &&
    g.account == request.account &&
    g.origin == request.origin &&
    decide (request.field ∈ g.fields) &&
    decide (now < g.expiresAt)

theorem authorized_iff (valid grants request now) :
    authorize valid grants request now = true ↔
      valid = true ∧ ∃ g ∈ grants,
        g.projectId = request.projectId ∧ g.account = request.account ∧
        g.origin = request.origin ∧ request.field ∈ g.fields ∧ now < g.expiresAt := by
  simp [authorize, List.any_eq_true, and_assoc]

theorem denial_persists (valid grants request now later)
    (denied : authorize valid grants request now = false) (elapsed : now ≤ later) :
    authorize valid grants request later = false := by
  apply Bool.eq_false_iff.mpr
  intro allowed
  obtain ⟨ok, g, mem, project, account, origin, field, expiry⟩ :=
    (authorized_iff ..).mp allowed
  have earlier := (authorized_iff valid grants request now).mpr
    ⟨ok, g, mem, project, account, origin, field, Nat.lt_of_le_of_lt elapsed expiry⟩
  simp [denied] at earlier

end AgentAuthPolicy
open AgentAuthPolicy

def grantField (k : Nat) : Field :=
  match k % 4 with
  | 0 => .password
  | 1 => .totp
  | 2 => .email_otp
  | _ => .passkey

def requestField (k : Nat) : Field :=
  match k % 3 with
  | 0 => .totp
  | 1 => .email_otp
  | _ => .passkey

def grant (i : Nat) : Grant :=
  ⟨if i.testBit 0 then "p" else "p2",
   if i.testBit 1 then "ci" else "other",
   if i.testBit 2 then "https://e.test" else "https://e.test:444",
   [grantField ((i >>> 3) % 4)],
   if i.testBit 5 then 100 else 99⟩

def main : IO Unit := do
  for i in [:64] do
    for j in [:64] do
      let field := requestField (i + j)
      for now in [98, 99, 100] do
        IO.println (authorize true [grant i, grant j] ⟨"p", "ci", "https://e.test", field⟩ now)
