; Per-axis merge abstraction. Timestamps are positive integers.
; An absent axis has no prior timestamp, regardless of other-axis measurements.
(set-logic QF_LIA)
(declare-const hasAxis Bool)
(declare-const priorAt Int)
(declare-const recordAt Int)
(declare-const incomingAt Int)
(declare-const incomingAxis Bool)
(declare-const previousScore Int)
(declare-const incomingScore Int)
(assert (> priorAt 0))
(assert (> recordAt 0))
(assert (> incomingAt 0))
(assert (=> hasAxis (>= recordAt priorAt)))
(define-fun oldAccept () Bool (and incomingAxis (>= incomingAt (ite hasAxis priorAt recordAt))))
(define-fun accept () Bool (and incomingAxis (or (not hasAxis) (>= incomingAt priorAt))))
(define-fun nextHasAxis () Bool (or hasAxis accept))
(define-fun nextAt () Int (ite accept incomingAt priorAt))
(define-fun nextScore () Int (ite accept incomingScore previousScore))
; Old bug: a newer observation of another axis creates a phantom timestamp.
(push)
(assert (not hasAxis))
(assert incomingAxis)
(assert (< incomingAt recordAt))
(assert (not oldAccept))
(check-sat) ; SAT
(pop)
; A first observation cannot be discarded.
(push)
(assert (not hasAxis))
(assert incomingAxis)
(assert (not nextHasAxis))
(check-sat) ; UNSAT
(pop)
; Existing evidence cannot lose coverage.
(push)
(assert hasAxis)
(assert (not nextHasAxis))
(check-sat) ; UNSAT
(pop)
; Existing timestamp never goes backwards.
(push)
(assert hasAxis)
(assert (< nextAt priorAt))
(check-sat) ; UNSAT
(pop)
; Older same-axis observations cannot overwrite the current score.
(push)
(assert hasAxis)
(assert (< incomingAt priorAt))
(assert (distinct nextScore previousScore))
(check-sat) ; UNSAT
(pop)
; No observation of an axis means no mutation to its existing score.
(push)
(assert hasAxis)
(assert (not incomingAxis))
(assert (distinct nextScore previousScore))
(check-sat) ; UNSAT
(pop)
; Equal timestamps deliberately permit the later publication to win.
(push)
(assert hasAxis)
(assert incomingAxis)
(assert (= incomingAt priorAt))
(assert (not accept))
(check-sat) ; UNSAT
(pop)
