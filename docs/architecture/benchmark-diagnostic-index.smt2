; Abstract one-key projection; input keys are strings, list and index agree.
(set-logic QF_UF)
(declare-const listHas Bool)
(declare-const indexed Bool)
(declare-const active Bool)
(declare-const existingDiagnostic Bool)
(declare-const persistedDiagnostic Bool)
(define-fun appendProfile () Bool (and persistedDiagnostic (not indexed)))
(define-fun copyDiagnostic () Bool (and persistedDiagnostic indexed (not active) (not existingDiagnostic)))
(define-fun nextIndexed () Bool (or indexed appendProfile))
(define-fun nextListHas () Bool (or listHas appendProfile))
(push)
(assert (= indexed listHas))
(assert (distinct nextIndexed nextListHas))
(check-sat) ; UNSAT
(pop)
(push)
(assert (= indexed listHas))
(assert (distinct appendProfile (and persistedDiagnostic (not listHas))))
(check-sat) ; UNSAT
(pop)
(push)
(assert active)
(assert copyDiagnostic)
(check-sat) ; UNSAT
(pop)
(push)
(assert existingDiagnostic)
(assert copyDiagnostic)
(check-sat) ; UNSAT
(pop)
(push)
(assert appendProfile)
(assert (and persistedDiagnostic (not nextIndexed)))
(check-sat) ; UNSAT
(pop)
; Counterexample if the index is not updated after synthetic append.
(push)
(assert (not indexed))
(assert persistedDiagnostic)
(assert appendProfile)
(assert (and persistedDiagnostic (not indexed)))
(check-sat) ; SAT
(pop)
