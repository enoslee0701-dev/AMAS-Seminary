import { useEffect, useState } from 'react';
import { fetchRoles } from './supabaseAuth';

/** 服务器认定的角色。只用来决定要不要显示入口，真正放行由服务器判定。 */
export function useServerRoles(): string[] | null {
  const [roles, setRoles] = useState<string[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchRoles().then(r => { if (!cancelled) setRoles(r); });
    return () => { cancelled = true; };
  }, []);
  return roles;
}
