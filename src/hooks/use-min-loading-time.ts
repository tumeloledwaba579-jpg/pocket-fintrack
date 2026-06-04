import { useEffect, useRef, useState } from "react";

export function useMinLoadingTime(isLoading: boolean, minMs = 400) {
  const [show, setShow] = useState(isLoading);
  const startRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (isLoading) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      startRef.current = Date.now();
      setShow(true);
      return;
    }

    if (startRef.current === null) {
      setShow(false);
      return;
    }

    const elapsed = Date.now() - startRef.current;
    const remaining = minMs - elapsed;

    if (remaining <= 0) {
      setShow(false);
      startRef.current = null;
    } else {
      timerRef.current = setTimeout(() => {
        setShow(false);
        startRef.current = null;
        timerRef.current = null;
      }, remaining);
    }

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [isLoading, minMs]);

  return show;
}
