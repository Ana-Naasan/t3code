-- Run with lean +leanprover/lean4:v4.36.0 AgentAuthPolicy.lean
-- Model of authorizeAgentAuth after decoding. The schema checks (including URL parsing)
-- are abstract inputs. This proof does not verify the TypeScript compiler or parser.
namespace AgentAuthPolicy

inductive Field where
  | username | password | totp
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

def grant (i : Nat) : Grant :=
  ⟨if i.testBit 0 then "p" else "p2",
   if i.testBit 1 then "ci" else "other",
   if i.testBit 2 then "https://e.test" else "https://e.test:444",
   if i.testBit 3 then [.totp] else [.password],
   if i.testBit 4 then 100 else 99⟩

def main : IO Unit := do
  for i in [:32] do
    for j in [:32] do
      for now in [98, 99, 100] do
        IO.println (authorize true [grant i, grant j] ⟨"p", "ci", "https://e.test", .totp⟩ now)
