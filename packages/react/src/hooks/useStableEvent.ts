import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

const useCommittedEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Stable callback that reads the latest committed handler without re-subscribing. */
export function useStableEvent<Args extends unknown[], Result>(
    handler: (...args: Args) => Result,
): (...args: Args) => Result {
    const handlerRef = useRef(handler)
    useCommittedEffect(() => {
        handlerRef.current = handler
    })
    return useCallback((...args: Args) => handlerRef.current(...args), [])
}
