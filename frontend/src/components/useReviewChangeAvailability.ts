import { useEffect, useState } from 'react';

export function useReviewChangeAvailability(availableAt: string | null | undefined) {
  const [reportedDeadline, setReportedDeadline] = useState(0);
  const [now, setNow] = useState(Date.now);
  const deadline = Math.max(Date.parse(availableAt ?? '') || 0, reportedDeadline);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      const current = Date.now();
      setNow(current);
      const remaining = deadline - current;
      if (remaining > 0) {
        const next = remaining > 60_000 ? remaining - 60_000 : Math.min(1_000, remaining);
        timer = setTimeout(tick, next);
      }
    }
    tick();
    return () => clearTimeout(timer);
  }, [deadline]);

  return {
    deadline,
    seconds: Math.max(0, Math.ceil((deadline - now) / 1_000)),
    updateDeadline: (serverDate: string) => setReportedDeadline(Date.parse(serverDate)),
  };
}
