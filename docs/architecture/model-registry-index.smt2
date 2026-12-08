; Inductive membership abstraction for one arbitrary provider/model ID.
; Assumes normalized string IDs, snapshot-local ownership and no external mutation.
(set-logic QF_UF)
(declare-const listHas Bool)
(declare-const indexHas Bool)
(declare-const sameId Bool)
(declare-const active Bool)
(declare-const officialHint Bool)
(declare-const liveEvidence Bool)
(declare-const savedEvidence Bool)
(define-fun scanAppend () Bool (not listHas))
(define-fun indexAppend () Bool (not indexHas))
(define-fun nextListHas () Bool (or listHas (and scanAppend sameId)))
(define-fun nextIndexHas () Bool (or indexHas (and indexAppend sameId)))
(define-fun admitted () Bool (or liveEvidence (and active officialHint)))
; Equal membership implies identical append decisions.
(push)
(assert (= listHas indexHas))
(assert (distinct scanAppend indexAppend))
(check-sat) ; UNSAT
(pop)
; One append preserves equality: inductive step.
(push)
(assert (= listHas indexHas))
(assert (distinct nextListHas nextIndexHas))
(check-sat) ; UNSAT
(pop)
; Existing membership cannot be appended twice.
(push)
(assert indexHas)
(assert indexAppend)
(check-sat) ; UNSAT
(pop)
; Saved-only IDs cannot authorize a direct bridge.
(push)
(assert savedEvidence)
(assert (not liveEvidence))
(assert (not officialHint))
(assert admitted)
(check-sat) ; UNSAT
(pop)
; A trusted hint without active provider cannot authorize the bridge.
(push)
(assert officialHint)
(assert (not active))
(assert (not liveEvidence))
(assert admitted)
(check-sat) ; UNSAT
(pop)
; A reused index with different live membership gives a counterexample.
(push)
(assert (distinct listHas indexHas))
(assert (distinct scanAppend indexAppend))
(check-sat) ; SAT
(pop)
