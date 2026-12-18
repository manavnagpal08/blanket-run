import { parseHttpsOrigin } from "./origin-policy";

/** Public mode remains hard-disabled until tenant isolation is implemented. */
const TENANT_ISOLATION_IMPLEMENTED = false;

export function trustedRequestOrigin(host: string | null, configuredHttpsOrigin?: string): string | null {
  if (configuredHttpsOrigin) {
    const origin = parseHttpsOrigin(configuredHttpsOrigin);
    if (!TENANT_ISOLATION_IMPLEMENTED || !origin) return null;
    return host === new URL(origin).host ? origin : null;
  }
  if (!host || !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)) return null;
  return `http://${host}`;
}
