; Native catalog settlement, pinned authority, and lifecycle abstraction.
; This is a one-step model; JS scheduling/Host behavior is separately tested.
(set-logic QF_UF)
(declare-const current Bool)
(declare-const refreshing Bool)
(declare-const demandPending Bool)
(declare-const changed Bool)
(declare-const pending Bool)
(declare-const retired Bool)
(declare-const hasPinned Bool)
(declare-const pinnedAvailable Bool)
(declare-const registered Bool)
(declare-const resources Bool)
(define-fun settles () Bool (and (not refreshing) (not demandPending)))
(define-fun emit () Bool (and current settles (or pending changed)))
(define-fun nextPending () Bool (ite retired false (ite current (and (not settles) (or pending changed)) pending)))
(define-fun fallback () Bool (not hasPinned))
(define-fun resourcesAfter () Bool (and registered resources))
; While a discovery batch is still running or has not acknowledged full demand, no publication.
(push)
(assert (or refreshing demandPending))
(assert emit)
(check-sat) ; UNSAT
(pop)
; A progress-only settled snapshot cannot emit a model-change notification.
(push)
(assert (not changed))
(assert (not pending))
(assert emit)
(check-sat) ; UNSAT
(pop)
; A pending real change is emitted once at settlement, clearing pending.
(push)
(assert current)
(assert settles)
(assert pending)
(assert (or (not emit) nextPending))
(check-sat) ; UNSAT
(pop)
; Retiring demand removes the old notification obligation.
(push)
(assert retired)
(assert nextPending)
(check-sat) ; UNSAT
(pop)
; A disappeared pinned service does not grant permission to switch authority.
(push)
(assert hasPinned)
(assert (not pinnedAvailable))
(assert fallback)
(check-sat) ; UNSAT
(pop)
; Failure to install the lifecycle owner releases its allocated subscriptions.
(push)
(assert resources)
(assert (not registered))
(assert resourcesAfter)
(check-sat) ; UNSAT
(pop)
; Old registration without a cleanup catch leaves allocated resources on failure.
(push)
(assert resources)
(assert (not registered))
(check-sat) ; SAT
(pop)
; Old progress comparison can trigger an event despite unchanged membership.
(push)
(assert current)
(assert refreshing)
(assert (not changed))
(assert (not pending))
(check-sat) ; SAT
(pop)
