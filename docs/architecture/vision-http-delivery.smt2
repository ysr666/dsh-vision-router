; One request-local successful image preparation, sequential fallback callers.
(set-logic QF_LIA)
(declare-const prepared Bool)
(declare-const aborted Bool)
(declare-const readSucceeded Bool)
(declare-const imageCount Int)
(declare-const attempts Int)
(declare-const reads Int)
(assert (and (>= imageCount 1) (<= imageCount 4) (>= attempts 0) (>= reads 0)))
(define-fun served () Bool (and (not aborted) (or prepared readSucceeded)))
(define-fun prepared1 () Bool (or prepared (and (not aborted) readSucceeded)))
(define-fun reads1 () Int (+ reads (ite (and (not prepared) (not aborted) readSucceeded) imageCount 0)))
; Abort never returns prepared content.
(push)(assert aborted)(assert served)(check-sat)(pop)
; Failed initial preparation is never published.
(push)(assert (not prepared))(assert (not aborted))(assert (not readSucceeded))(assert prepared1)(check-sat)(pop)
; A successful retry after an initial failure can publish.
(push)(assert (not prepared))(assert (not aborted))(assert readSucceeded)(assert prepared1)(assert served)(check-sat)(pop)
; Once prepared, all subsequent successful fallback attempts add no reads.
(push)(assert prepared)(assert (not aborted))(assert (not (= reads1 reads)))(check-sat)(pop)
; In a failure-free preparation, one batch of image reads suffices.
(push)(assert (= reads (ite prepared imageCount 0)))(assert (or prepared readSucceeded))(assert (not aborted))(assert (not (= reads1 imageCount)))(check-sat)(pop)
