; Discovery filtering for a fixed provider registry/settings snapshot.
(set-logic QF_UF)
(declare-const excluded Bool)
(declare-const listed Bool)
(declare-const image Bool)
(declare-const attemptable Bool)
(define-fun oldCandidate () Bool (and listed image attemptable (not excluded)))
(define-fun newListed () Bool (and listed (not excluded)))
(define-fun newCandidate () Bool (and newListed image attemptable (not excluded)))
(push)(assert (not (= oldCandidate newCandidate)))(check-sat)(pop)
(push)(assert excluded)(assert newListed)(check-sat)(pop)
(push)(assert (not excluded))(assert listed)(assert (not newListed))(check-sat)(pop)
; A registry/settings change may make an excluded route eligible next call:
; exclusion is request-local, not a persistent negative cache.
(declare-const excludedNext Bool)
(push)(assert excluded)(assert (not excludedNext))(assert listed)(assert image)(assert attemptable)(check-sat)(pop)
