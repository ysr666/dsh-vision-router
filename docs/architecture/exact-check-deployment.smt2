; Abstraction of observable deployment fingerprints, not a proof of JS execution.
; No claim about hidden credentials or transient ABA changes.
(set-logic QF_LIA)
(declare-const observed Int)
(declare-const beforeRequest Int)
(declare-const afterRequest Int)
(declare-const atRecord Int)
(declare-const rendered Int)
(declare-const hasIdentity Bool)
(declare-const nativeImage Bool)
(declare-const success Bool)
(define-fun admission () Bool (= observed beforeRequest))
(define-fun completedCurrent () Bool (= observed afterRequest))
(define-fun publishable () Bool (and hasIdentity admission completedCurrent (= observed atRecord)))
; Name-only recording can write evidence for a different deployment.
(push)
(assert hasIdentity)
(assert (distinct observed atRecord))
(check-sat) ; SAT
(pop)
; Recording guard disallows evidence for a different observable identity.
(push)
(assert publishable)
(assert (distinct observed atRecord))
(check-sat) ; UNSAT
(pop)
; A deployment changed during preflight cannot pass admission.
(push)
(assert admission)
(assert (distinct observed beforeRequest))
(check-sat) ; UNSAT
(pop)
; Unsupported-image verdict needs the same deployment and native delivery.
(push)
(assert (and publishable (not success) nativeImage))
(assert (or (not nativeImage) (distinct observed atRecord)))
(check-sat) ; UNSAT
(pop)
; Rendered verification is scoped to the observed deployment fingerprint.
(push)
(assert (and success publishable (= observed rendered)))
(assert (distinct observed rendered))
(check-sat) ; UNSAT
(pop)
; An intermediate ABA change can evade snapshot comparisons.
(push)
(declare-const duringRequest Int)
(assert publishable)
(assert (distinct observed duringRequest))
(check-sat) ; SAT
(pop)
