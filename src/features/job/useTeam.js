import { useEffect, useState } from 'react';
import { listTeam } from '../../api/jobs';

/** Team members (id, full_name, trade_role) for the labour picker; [] until loaded or if unavailable. */
export function useTeam() {
  const [team, setTeam] = useState([]);
  useEffect(() => {
    let live = true;
    listTeam().then(t => live && setTeam(t || [])).catch(() => {});
    return () => { live = false; };
  }, []);
  return team;
}
