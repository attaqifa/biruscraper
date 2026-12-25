import { useEffect, useState } from 'react';

// The current time, refreshed twice a minute so countdowns and the "now" marker stay honest.
export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const tick = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(tick); }, []);
  return now;
}
