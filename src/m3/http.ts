export function reply(status: number, value: object | null = null, sessionCookie?: string) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  if (sessionCookie) headers.set('Set-Cookie', sessionCookie);
  return value === null ? new Response(null, { status, headers }) : Response.json(value, { status, headers });
}

export function bearer(request: Request) {
  return /^Bearer (\S+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
}

export function downloadReply(body: ReadableStream<Uint8Array>, name: string) {
  const encoded = encodeURIComponent(name).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16));
  return new Response(body, { headers: {
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encoded}`,
  } });
}
