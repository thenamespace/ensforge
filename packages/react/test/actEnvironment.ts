// React warns about updates outside `act` unless the environment declares that tests wrap them, as testing libraries do.
// oxlint-disable-next-line effect/no-global-this
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
