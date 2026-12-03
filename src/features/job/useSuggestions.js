import { useEffect, useState } from 'react';
import { customerSuggestions, materialSuggestions } from '../../api/jobs';

/** Past customers and materials for type-ahead suggestions; [] until loaded or if unavailable. */
export function useSuggestions(enabled = true) {
  const [customers, setCustomers] = useState([]);
  const [materials, setMaterials] = useState([]);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    customerSuggestions().then(r => live && setCustomers(r || [])).catch(() => {});
    materialSuggestions().then(r => live && setMaterials(r || [])).catch(() => {});
    return () => { live = false; };
  }, [enabled]);
  return { customers, materials };
}
