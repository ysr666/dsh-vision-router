; Abstract induction on the count of preceding matches.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const c Int)
(declare-const hit Bool)
(assert (>= n 0))
(assert (= c (ite (< n 31) n 31)))
(define-fun n1 () Int (+ n (ite hit 1 0)))
(define-fun c1 () Int (+ c (ite (and (< c 31) hit) 1 0)))
(push)(assert (not (= c1 (ite (< n1 31) n1 31))))(check-sat)(pop)
(push)(assert (not (= (> c1 30) (> n1 30))))(check-sat)(pop)
(push)(assert (or (< c1 0) (> c1 31)))(check-sat)(pop)
(push)(assert (= c 31))(assert (not (= c1 c)))(check-sat)(pop)
; Membership in the visible ordered prefix is unchanged.
(push)(assert (not (= (and hit (< c 30)) (and hit (< n 30)))))(check-sat)(pop)
; Counterexample: cap of 30 loses overflow information.
(push)(assert (= n 31))(assert (= (ite (< n 30) n 30) 30))(assert (> n 30))(check-sat)(pop)
