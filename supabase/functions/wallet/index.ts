// Edge Function: wallet. Saves a ticket to Google Wallet or Apple Wallet (13 Dec 2026).
//
// POST, signed in:  { kind: 'google' | 'apple', ticket_id }
//   google: answers { url } — the "Save to Google Wallet" page for that ticket,
//           which shows the same changing code as My tickets.
//   apple:  answers { url } — a link, good for 10 minutes, that downloads the
//           iPhone card (no code to scan; see passes.js).
// GET ?pass=<link>:  the Apple Wallet card itself (.pkpass). Safari opens it
//   straight in Wallet. The link is signed here, so no sign-in is needed.
//
// Turn "Verify JWT" OFF for this function: the GET link has no sign-in header,
// and the POST checks the sign-in itself (withSupabase, auth: 'user').
//
// Secrets:
//   APP_URL                         the app's address (already set)
//   GOOGLE_WALLET_ISSUER_ID         from the Google Pay & Wallet Console
//   GOOGLE_WALLET_SERVICE_ACCOUNT   the service account's JSON key, whole
//   APPLE_PASS_TYPE_ID              e.g. pass.com.mydstudio.plusespot
//   APPLE_TEAM_ID                   the Apple Developer team id
//   APPLE_PASS_CERT, APPLE_PASS_KEY the Pass Type ID certificate and its key (PEM)
//   APPLE_WWDR_CERT                 Apple's WWDR intermediate certificate (PEM)
//   WALLET_LINK_SECRET              any long random text (signs the Apple links)
// A wallet whose secrets are missing answers 503 'wallet_not_set_up'.

import { withSupabase } from 'npm:@supabase/server@^1';
import { createClient } from 'npm:@supabase/supabase-js@2';
import forge from 'npm:node-forge@1.3.1';
import { zipSync, strToU8 } from 'npm:fflate@0.8.2';
import { googleTicket, googleSaveClaims, googleSaveUrl, applePass, appleManifest, passLinkBody, readPassLink, PASS_LINK_MINUTES } from './passes.js';

const env = (name: string) => Deno.env.get(name) ?? '';
const fail = (message: string, status = 400) => Response.json({ error: message }, { status });

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = (value: string) => b64url(new TextEncoder().encode(value));

function pemBytes(pem: string) {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
}

/** A JWT signed with the Google service account's key (RS256). */
async function signGoogle(claims: object, privateKeyPem: string) {
  const key = await crypto.subtle.importKey('pkcs8', pemBytes(privateKeyPem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const head = `${b64urlText(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64urlText(JSON.stringify(claims))}`;
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head)));
  return `${head}.${b64url(signature)}`;
}

async function hmacHex(text: string) {
  const secret = env('WALLET_LINK_SECRET');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha1Hex(bytes: Uint8Array) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const appleReady = () => ['APPLE_PASS_TYPE_ID', 'APPLE_TEAM_ID', 'APPLE_PASS_CERT', 'APPLE_PASS_KEY', 'APPLE_WWDR_CERT', 'WALLET_LINK_SECRET'].every((name) => env(name));
const googleReady = () => ['GOOGLE_WALLET_ISSUER_ID', 'GOOGLE_WALLET_SERVICE_ACCOUNT'].every((name) => env(name));

const TICKET = 'id, code, owner_id, checked_in_at, ticket_types(name), events(id, title, starts_at, ends_at, venue, city, status)';

/** The .pkpass file for one ticket. */
async function pkpass(ticket: any) {
  const appUrl = env('APP_URL');
  const pass = applePass({
    ticketId: ticket.id, code: ticket.code, ticketType: ticket.ticket_types?.name, event: ticket.events,
    appUrl, passTypeId: env('APPLE_PASS_TYPE_ID'), teamId: env('APPLE_TEAM_ID'),
  });
  const base = appUrl.replace(/[?#].*$/, '').replace(/\/?$/, '/');
  const [small, big] = await Promise.all(['icons/icon-192.png', 'icons/icon-512.png'].map(async (path) => new Uint8Array(await (await fetch(base + path)).arrayBuffer())));
  const files: Record<string, Uint8Array> = {
    'pass.json': strToU8(JSON.stringify(pass)),
    'icon.png': small, 'icon@2x.png': small, 'icon@3x.png': big,
    'logo.png': small, 'logo@2x.png': big,
  };
  const hashes: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) hashes[name] = await sha1Hex(bytes);
  const manifest = appleManifest(hashes);

  const certificate = forge.pki.certificateFromPem(env('APPLE_PASS_CERT'));
  const wwdr = forge.pki.certificateFromPem(env('APPLE_WWDR_CERT'));
  const key = forge.pki.privateKeyFromPem(env('APPLE_PASS_KEY'));
  const signed = forge.pkcs7.createSignedData();
  signed.content = forge.util.createBuffer(manifest, 'utf8');
  signed.addCertificate(certificate);
  signed.addCertificate(wwdr);
  signed.addSigner({
    key, certificate, digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  signed.sign({ detached: true });
  const signature = Uint8Array.from(forge.asn1.toDer(signed.toAsn1()).getBytes(), (c: string) => c.charCodeAt(0));
  return zipSync({ ...files, 'manifest.json': strToU8(manifest), signature });
}

/** GET ?pass=<link>: the Apple card. */
async function applePassDownload(req: Request) {
  if (!appleReady()) return fail('wallet_not_set_up', 503);
  const link = new URL(req.url).searchParams.get('pass') ?? '';
  const [body, mac] = [link.slice(0, link.lastIndexOf('.')), link.slice(link.lastIndexOf('.') + 1)];
  const ticketId = readPassLink(body);
  if (!ticketId || mac !== await hmacHex(body)) return fail('link_expired', 403);
  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const { data: ticket } = await admin.from('tickets').select(TICKET).eq('id', ticketId).maybeSingle();
  if (!ticket || ticket.checked_in_at) return fail('ticket_unavailable', 404);
  return new Response(await pkpass(ticket), {
    headers: { 'Content-Type': 'application/vnd.apple.pkpass', 'Content-Disposition': `attachment; filename="plusespot-${ticket.code}.pkpass"`, 'Cache-Control': 'no-store' },
  });
}

const signedIn = withSupabase({ auth: 'user' }, async (req: Request, ctx: any) => {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return fail('bad_request');
  }
  const userId = ctx.userClaims?.id ?? ctx.userClaims?.sub;
  const { data: ticket } = await ctx.supabase.from('tickets').select(TICKET).eq('id', body.ticket_id).maybeSingle();
  if (!ticket || ticket.owner_id !== userId) return fail('not_your_ticket', 403);
  if (ticket.checked_in_at) return fail('ticket_used');

  if (body.kind === 'apple') {
    if (!appleReady()) return fail('wallet_not_set_up', 503);
    const linkBody = passLinkBody(ticket.id, Date.now() + PASS_LINK_MINUTES * 60_000);
    const url = `${env('SUPABASE_URL')}/functions/v1/wallet?pass=${linkBody}.${await hmacHex(linkBody)}`;
    return Response.json({ url });
  }

  if (body.kind === 'google') {
    if (!googleReady()) return fail('wallet_not_set_up', 503);
    const { data: keys } = await ctx.supabase.rpc('my_ticket_keys');
    const secret = (keys ?? []).find((row: any) => row.ticket_id === ticket.id)?.secret;
    if (!secret) return fail('not_your_ticket', 403);
    const { data: profile } = await ctx.supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle();
    const account = JSON.parse(env('GOOGLE_WALLET_SERVICE_ACCOUNT'));
    const appUrl = env('APP_URL');
    const base = appUrl.replace(/[?#].*$/, '').replace(/\/?$/, '/');
    const { eventClass, ticket: object } = googleTicket({
      ticketId: ticket.id, code: ticket.code, secret, secretTag: (await sha1Hex(new TextEncoder().encode(secret))).slice(0, 8),
      ticketType: ticket.ticket_types?.name, holder: profile?.full_name ?? null, event: ticket.events,
      appUrl, logoUrl: `${base}icons/icon-192.png`, issuerId: env('GOOGLE_WALLET_ISSUER_ID'),
    });
    const claims = googleSaveClaims({ serviceEmail: account.client_email, origins: [new URL(base).origin], eventClass, ticket: object });
    return Response.json({ url: googleSaveUrl(await signGoogle(claims, account.private_key)) });
  }
  return fail('bad_request');
});

export default {
  fetch(req: Request) {
    if (req.method === 'GET' && new URL(req.url).searchParams.has('pass')) return applePassDownload(req);
    return signedIn(req);
  },
};
