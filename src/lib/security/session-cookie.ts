/** Public HTTPS sessions are always Secure, even outside NODE_ENV=production. */
export function secureSessionCookie(nodeEnv: string | undefined, httpsOrigin: string | undefined): boolean {
  return nodeEnv === "production" || !!httpsOrigin;
}
